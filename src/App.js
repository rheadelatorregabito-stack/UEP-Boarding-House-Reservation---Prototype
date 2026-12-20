import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Navigate, Outlet, Route, Routes, useLocation, useNavigate, useParams,
} from 'react-router-dom';

import WelcomeRoleSelect from './components/WelcomeRoleSelect/WelcomeRoleSelect';
import BoarderLogin from './components/BoarderLogin/BoarderLogin';
import BoarderRegister from './components/BoarderRegister/BoarderRegister';
import OwnerLogin from './components/OwnerLogin/OwnerLogin';
import OwnerRegister from './components/OwnerRegister/OwnerRegister';
import SendCredentials from './components/SendCredentials/SendCredentials';
import CredentialsUnderReview from './components/CredentialsUnderReview/CredentialsUnderReview';

import BoarderHome from './components/BoarderHome/BoarderHome';
import PostDetails from './components/PostDetails/PostDetails';
import Reviews from './components/Reviews/Reviews';
import MessagesPage from './components/Messages/MessagesPage';
import Profile from './components/Profile/Profile';
import EditProfile from './components/EditProfile/EditProfile';

import WriteReview from './components/WriteReview/WriteReview';
import PostEditor from './components/PostEditor/PostEditor';
import {
  PostSaved,
  ReservationSent,
  ReviewRequestSent,
  ReviewSubmitted,
} from './components/StatusScreens/StatusScreens';

import * as ownerApi from './api/owners';
import * as boarderApi from './api/boarders';
import * as listingsApi from './api/listings';
import { saveListingWithPhotos } from './api/saveListing';
import * as reviewsApi from './api/reviews';
import * as reservationsApi from './api/reservations';
import * as messagesApi from './api/messages';
import * as profileApi from './api/profile';
import {
  clearSession, getSession, getTabSession, onUnauthorized, setSession, watchSession,
} from './api/client';
import LoadingScreen from './components/shared/LoadingScreen';
import UnreadMessagesProvider from './notifications/UnreadMessages';
// What a profile screen shows before the server has sent the account's own details.
const EMPTY_PROFILE = {
  name: '', email: '', phone: '', bio: '', school: '', address: '', facebook: '', instagram: '', messenger: '', photo: null,
};

/* Listings live in MySQL and come from the API (src/api/listings.js). */
const listingPath = (listing) => `/listings/${listing.id}`;

// Kept in this browser before posts, credential statuses, messages and profiles moved to the database.
const RETIRED_STORAGE_KEYS = [
  'boardease:v1:ownerListings', 'boardease:v1:ownerCredentials',
  'boardease:v1:boarderProfile', 'boardease:v1:ownerProfile',
  'boardease:v1:boarderThreads', 'boardease:v1:ownerThreads', 'boardease:v1:chatOwnerIds',
];

// Credential status from the database → the value the owner screens use ('review' | 'approved').
// 'none' (nothing sent) and 'rejected' (must resend) both send the owner back to the camera step.
const CREDENTIAL_VIEW = { pending: 'review', approved: 'approved' };

// Screens for people who aren't logged in. A session restored on one of these goes to its home screen;
// on any other path (e.g. a refresh on /boarder-messages) the user stays where they were.
const SIGNED_OUT_PATHS = ['/', '/boarder-login', '/boarder-register', '/owner-login', '/owner-register'];

/* Layout route that renders its child routes only when `allowed`, otherwise redirects.
   Sessions live in memory, so a refresh or a stale back/forward entry lands on a safe screen. */
function Guard({ allowed, redirectTo }) {
  return allowed ? <Outlet /> : <Navigate to={redirectTo} replace />;
}

/* Revoke and forget the session this tab holds, if any, before another one replaces it or on log-out.
   The server call is not waited for, and its errors (e.g. already expired) are ignored. */
function endPreviousSession() {
  const previous = getTabSession();
  if (!previous) return;
  clearSession(); // first, so the log-out call's own 401 changes nothing
  if (previous.role === 'owner') ownerApi.logoutOwner(previous.token);
  else if (previous.role === 'boarder') boarderApi.logoutBoarder(previous.token);
}

/* /listings/:id/reviews — the listing's reviews from GET /api/listings/:id/reviews. Actions (request,
   delete) report their errors here; after a change the list is loaded again. */
function ListingReviewsPage({
  listing, session, nav, requestStatus, onBack, onRequestReview, onViewRequest, onWriteReview, onDeleteReview,
}) {
  const [data, setData] = useState(null); // { reviews, summary }
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let live = true;
    reviewsApi.getListingReviews(listing.id)
      .then((result) => { if (live) { setData(result); setLoadError(''); } })
      .catch((error) => { if (live) setLoadError(error.message); });
    return () => { live = false; };
  }, [listing.id, reloadKey]);

  const act = (action) => async (...args) => {
    setBusy(true);
    setActionError('');
    try {
      if (await action(...args) !== false) setReloadKey((k) => k + 1);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setBusy(false);
    }
  };

  if (!data) {
    return loadError
      ? <LoadingScreen title="Reviews unavailable" message={loadError} action={{ label: 'Back to post', onClick: onBack }} />
      : <LoadingScreen message="Loading reviews…" />;
  }
  return (
    <Reviews
      session={session}
      nav={nav}
      listing={listing}
      summary={data.summary}
      reviews={data.reviews}
      requestStatus={requestStatus}
      busy={busy}
      error={actionError}
      onBack={onBack}
      onRequestReview={onRequestReview && act(onRequestReview)}
      onViewRequest={onViewRequest}
      onWriteReview={onWriteReview}
      onDeleteReview={onDeleteReview && act(onDeleteReview)}
    />
  );
}

/* /listings/:id — loads the listing's details (all photos) from GET /api/listings/:id, so the page also
   works after a refresh or from a shared link. A listing already in the feed is shown at once. */
function ListingRoute({ findListing, onLoaded, render, onBack }) {
  const { id } = useParams();
  const [state, setState] = useState({ status: 'loading', error: '' });

  useEffect(() => {
    let live = true;
    setState({ status: 'loading', error: '' });
    listingsApi.getListing(id)
      .then(({ listing }) => {
        if (!live) return;
        onLoaded(listing);
        setState({ status: 'ready', error: '' });
      })
      .catch((error) => { if (live) setState({ status: 'error', error: error.message }); });
    return () => { live = false; };
  }, [id, onLoaded]);

  if (state.status === 'error') {
    return <LoadingScreen title="Listing not found" message={state.error} action={{ label: 'Back to Home', onClick: onBack }} />;
  }
  const listing = findListing(Number(id));
  return listing ? render(listing) : <LoadingScreen message="Loading boarding house…" />;
}

function App() {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const [boarder, setBoarder] = useState(null);
  const [owner, setOwner] = useState(null);
  // True while a token saved by an earlier visit is being checked with GET /api/:role/me (see below).
  const [restoring, setRestoring] = useState(() => Boolean(getSession()));
  const [boarderProfile, setBoarderProfile] = useState(EMPTY_PROFILE);
  const [ownerProfile, setOwnerProfile] = useState(EMPTY_PROFILE);

  const [signup, setSignup] = useState(null);
  // The owner's credential status comes from the server (owner.credentials: 'review' | 'approved').
  const ownerApproved = owner?.credentials === 'approved';

  // Listings from the API: `catalog` = the public feed (for lookups by chats, reviews and the profile),
  // `myListings` = the logged-in owner's own (any status), `details` = opened listings with all photos.
  const [catalog, setCatalog] = useState([]);
  const [myListings, setMyListings] = useState([]);
  const [listingsError, setListingsError] = useState('');
  const [details, setDetails] = useState({});
  const [amenityOptions, setAmenityOptions] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  // Reservations live in MySQL (src/api/reservations.js). Student: theirs, newest first. Owner: pending and
  // approved ones for their listings.
  const [myReservations, setMyReservations] = useState([]);
  const [ownerReservations, setOwnerReservations] = useState([]);
  const [reservationsError, setReservationsError] = useState('');
  // Reviews live in MySQL (src/api/reviews.js). Student: request status per listing id, and their reviews
  // (null until loaded). Owner: review requests waiting for an answer.
  const [myReviewRequests, setMyReviewRequests] = useState({});
  const [myReviews, setMyReviews] = useState(null);
  const [reviewsError, setReviewsError] = useState('');
  const [ownerReviewRequests, setOwnerReviewRequests] = useState([]);
  const [reviewRequestsError, setReviewRequestsError] = useState('');
  // Messages live in MySQL (MessagesPage loads them). The chat to open, and the student's inbox for the
  // "Owners messaged" list on their profile.
  const [activeThreadId, setActiveThreadId] = useState(null);
  const [myConversations, setMyConversations] = useState([]);
  const [messagesError, setMessagesError] = useState('');
  const [editingListing, setEditingListing] = useState(null);
  const [savedListing, setSavedListing] = useState(null);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  // Another tab logged in or out: reload, so this tab shows the account that is actually saved.
  useEffect(() => watchSession(), []);

  useEffect(() => {
    try {
      RETIRED_STORAGE_KEYS.forEach((key) => window.localStorage.removeItem(key));
    } catch {
      // Storage unavailable: nothing to clean up.
    }
  }, []);

  const signedIn = Boolean(boarder || owner);
  const refreshCatalog = useCallback(() => listingsApi.listListings({ limit: 100, sort: 'newest' })
    .then((data) => setCatalog(data.listings))
    .catch(() => {}), []);
  const refreshMyListings = useCallback(() => listingsApi.getMyListings()
    .then((listings) => { setMyListings(listings); setListingsError(''); })
    .catch((error) => setListingsError(error.message)), []);

  useEffect(() => {
    if (signedIn) refreshCatalog();
  }, [signedIn, refreshCatalog]);

  // The admin approves or rejects credentials in the database (/admin), so ask the server for the owner's
  // status (GET /api/owners/me) whenever they change screen and when they come back to the tab (e.g. a
  // phone returning to the browser). Approval unlocks posting and removes the "under review" banner; a
  // rejection (also of an owner approved earlier) sends them back to the camera step.
  const ownerToken = owner?.token;
  const ownerNeedsCredentials = owner?.needsCredentials;
  const [statusCheck, setStatusCheck] = useState(0);
  useEffect(() => {
    if (!ownerToken) return undefined;
    const onVisible = () => { if (document.visibilityState === 'visible') setStatusCheck((n) => n + 1); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [ownerToken]);
  useEffect(() => {
    if (!ownerToken) return undefined;
    let cancelled = false;
    ownerApi.getOwnerStatus(ownerToken).then(({ credentialsStatus, credentialsReason }) => {
      if (cancelled) return;
      setOwner((o) => (o ? { ...o, credentials: CREDENTIAL_VIEW[credentialsStatus], credentialsReason: credentialsReason ?? null } : o));
      if (!CREDENTIAL_VIEW[credentialsStatus] && !ownerNeedsCredentials) {
        setOwner((o) => (o ? { ...o, needsCredentials: true } : o));
        navigate('/send-credentials');
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [pathname, statusCheck, ownerToken, ownerNeedsCredentials, navigate]);

  // The owner's own listings and the amenity choices for the post editor.
  useEffect(() => {
    if (!ownerToken) {
      setMyListings([]);
      return;
    }
    refreshMyListings();
    listingsApi.getAmenities().then(setAmenityOptions).catch(() => {});
  }, [ownerToken, ownerApproved, refreshMyListings]);

  const ownerName = ownerProfile.name;

  // Every listing this user has loaded (feed, own listings, opened details), by id; details win.
  const allListings = useMemo(() => {
    const byId = new Map();
    [...catalog, ...myListings, ...Object.values(details)].forEach((l) => byId.set(l.id, { ...byId.get(l.id), ...l }));
    return [...byId.values()];
  }, [catalog, myListings, details]);

  const selectedListing = allListings.find((l) => l.id === selectedId) ?? null;

  // A listing opened at /listings/:id: keep its details and make it the selected one.
  const onListingLoaded = useCallback((listing) => {
    setDetails((prev) => ({ ...prev, [listing.id]: listing }));
    setSelectedId(listing.id);
  }, []);
  const findListing = useCallback((id) => allListings.find((l) => l.id === id), [allListings]);

  const boarderName = boarderProfile.name;
  // photo: the profile picture shown in the top bar (the letter badge when there is none). It comes from
  // the saved profile, so it changes as soon as a new picture is saved or loaded from the server.
  const boarderSession = { role: 'boarder', email: boarder?.email, name: boarderName, photo: boarderProfile.photo || null };
  const ownerSession = {
    role: 'owner', email: owner?.email, name: ownerName, approved: ownerApproved, photo: ownerProfile.photo || null,
  };

  /* Edit profile → Save: profile details and social links first, then the new (or removed) picture.
     Each step updates the screens with what the server saved (links as full https:// URLs, the new avatar
     URL), so the top bar shows the new picture straight away. A failed step rejects with the server's
     message and field, which Edit profile shows next to that field. */
  const saveProfile = async (role, setProfile, profile, { photoFile, removePhoto } = {}) => {
    const { photo: preview, ...details } = profile;
    let saved = await profileApi.saveMyProfile(role, details);
    setProfile((p) => ({ ...p, ...details, ...saved }));
    if (photoFile) saved = await profileApi.uploadMyAvatar(role, photoFile);
    else if (removePhoto) saved = await profileApi.removeMyAvatar(role);
    else return;
    setProfile((p) => ({ ...p, ...saved }));
    if (preview?.startsWith('blob:')) URL.revokeObjectURL(preview);
  };

  // ---------- reviews ----------
  const boarderToken = boarder?.token;
  const onBoarderProfile = pathname === '/boarder-profile';
  const refreshBoarderReviews = useCallback(() => Promise.all([
    reviewsApi.getMyReviewRequests().then(setMyReviewRequests),
    reviewsApi.getMyReviews().then(setMyReviews),
  ]).then(() => setReviewsError('')).catch((error) => setReviewsError(error.message)), []);
  useEffect(() => {
    if (boarderToken) refreshBoarderReviews();
    else { setMyReviewRequests({}); setMyReviews(null); }
  }, [boarderToken, refreshBoarderReviews]);

  // The owner's pending review requests, checked again whenever they open their Profile or Messages.
  const refreshOwnerReviewRequests = useCallback(() => reviewsApi.getOwnerReviewRequests()
    .then((requests) => { setOwnerReviewRequests(requests); setReviewRequestsError(''); })
    .catch((error) => setReviewRequestsError(error.message)), []);
  const ownerScreenWithRequests = pathname === '/owner-profile' || pathname === '/owner-messages';
  useEffect(() => {
    if (owner?.token && !owner.needsCredentials && ownerScreenWithRequests) refreshOwnerReviewRequests();
  }, [owner?.token, owner?.needsCredentials, ownerScreenWithRequests, refreshOwnerReviewRequests]);

  const answerReviewRequest = async (request, status) => {
    try {
      await reviewsApi.answerReviewRequest(request.id, status);
    } catch (error) {
      setReviewRequestsError(error.message);
    }
    refreshOwnerReviewRequests();
  };

  const requestReview = async (listing) => {
    await reviewsApi.requestReview(listing.id);
    setMyReviewRequests((prev) => ({ ...prev, [listing.id]: 'pending' }));
    navigate(`${listingPath(listing)}/review-request-sent`);
    return false; // leaving the page: no need to reload its reviews
  };

  const submitReview = async (listing, review) => {
    const saved = await reviewsApi.submitReview(listing.id, review);
    setMyReviews((prev) => [saved, ...(prev ?? [])]);
    setMyReviewRequests((prev) => ({ ...prev, [listing.id]: 'reviewed' }));
    refreshCatalog(); // the listing's rating changed
    navigate(`${listingPath(listing)}/review-submitted`);
  };

  // Returns false when the student changes their mind, so nothing is reloaded.
  const deleteReview = async (review) => {
    if (!window.confirm('Delete your review? You can write a new one afterwards.')) return false;
    try {
      await reviewsApi.deleteReview(review.id);
    } finally {
      refreshBoarderReviews();
      refreshCatalog();
    }
    return true;
  };

  // ---------- messages ----------
  useEffect(() => {
    if (!boarderToken) setMyConversations([]);
    else if (onBoarderProfile) messagesApi.getConversations().then(setMyConversations).catch(() => {});
  }, [boarderToken, onBoarderProfile]);
  const ownersMessaged = [...new Map(myConversations.filter((c) => c.lastMessage)
    .map((c) => [c.with.id, { name: c.with.name }])).values()];

  // ---------- reservations ----------
  const refreshMyReservations = useCallback(() => reservationsApi.getMyReservations()
    .then((list) => { setMyReservations(list); setReservationsError(''); })
    .catch((error) => setReservationsError(error.message)), []);
  // Loaded at log-in and again on the profile, where the owner's answer shows up.
  useEffect(() => {
    if (boarderToken) refreshMyReservations();
    else setMyReservations([]);
  }, [boarderToken, onBoarderProfile, refreshMyReservations]);

  const refreshOwnerReservations = useCallback(() => reservationsApi.getOwnerReservations()
    .then((list) => { setOwnerReservations(list); setReservationsError(''); })
    .catch((error) => setReservationsError(error.message)), []);
  useEffect(() => {
    if (!owner?.token) setOwnerReservations([]);
    else if (!owner.needsCredentials && ownerScreenWithRequests) refreshOwnerReservations();
  }, [owner?.token, owner?.needsCredentials, ownerScreenWithRequests, refreshOwnerReservations]);

  const reserve = async (listing, details) => {
    const saved = await reservationsApi.createReservation(listing.id, details);
    setMyReservations((list) => [saved, ...list]);
    setSelectedId(listing.id);
    navigate('/reservation-sent');
  };

  const cancelReservation = async (reservation) => {
    if (!window.confirm(`Cancel your reservation at ${reservation.listing.name}?`)) return;
    let failure = '';
    try {
      await reservationsApi.cancelReservation(reservation.id);
    } catch (error) {
      failure = error.message;
    }
    await refreshMyReservations();
    if (failure) setReservationsError(failure);
    refreshCatalog(); // the slot count may have changed
  };

  const answerReservation = async (reservation, status) => {
    let failure = '';
    try {
      await reservationsApi.answerReservation(reservation.id, status);
    } catch (error) {
      failure = error.message;
    }
    await refreshOwnerReservations();
    if (failure) setReservationsError(failure); // e.g. the house is full
    refreshOwnerListings(); // approving takes a slot
  };

  // The numbers on the owner's profile (loaded further down).
  const [ownerStats, setOwnerStats] = useState(null);

  // Drop everything that belongs to the logged-in account, so nothing carries over to the next one.
  const resetSessionState = () => {
    setBoarder(null);
    setOwner(null);
    setBoarderProfile(EMPTY_PROFILE);
    setOwnerProfile(EMPTY_PROFILE);
    setSignup(null);
    setSelectedId(null);
    setActiveThreadId(null);
    setMyListings([]);
    setDetails({});
    setMyReservations([]);
    setOwnerReservations([]);
    setMyReviewRequests({});
    setMyReviews(null);
    setOwnerReviewRequests([]);
    setMyConversations([]);
    setOwnerStats(null);
    setSavedListing(null);
    setEditingListing(null);
    setListingsError('');
    setReservationsError('');
    setReviewsError('');
    setReviewRequestsError('');
    setMessagesError('');
  };

  // React Router runs navigations as transitions. Ending a session in that same transition keeps the
  // route guards from seeing the cleared session on the old screen and redirecting somewhere else first.
  const leaveSession = (path) => startTransition(() => {
    resetSessionState();
    navigate(path);
  });

  // A request rejected with 401 (expired or deleted session) has already cleared the saved token in
  // api/client.js; end the session here too. The ref keeps the handler pointing at the latest render.
  const leaveSessionRef = useRef(leaveSession);
  leaveSessionRef.current = leaveSession;
  useEffect(() => onUnauthorized(() => leaveSessionRef.current('/')), []);

  const logout = () => {
    endPreviousSession();
    leaveSession('/');
  };

  const openPost = (listing) => {
    setSelectedId(listing.id);
    navigate(listingPath(listing));
  };

  const openReviews = (listing) => {
    setSelectedId(listing.id);
    navigate(`${listingPath(listing)}/reviews`);
  };

  // Boarder → Messages, optionally opening (or starting) the conversation about a listing.
  const openBoarderMessages = async (listing) => {
    setMessagesError('');
    let conversationId = null;
    if (listing) {
      try {
        conversationId = (await messagesApi.openConversation(listing.id)).id;
      } catch (error) {
        setMessagesError(error.message);
      }
    }
    setActiveThreadId(conversationId);
    navigate('/boarder-messages');
  };

  // The editor needs the listing's details (all photos with their ids), so they are loaded first.
  const openEditor = async (listing = null) => {
    if (!listing) {
      setEditingListing(null);
      navigate('/owner-post');
      return;
    }
    try {
      const { listing: full } = await listingsApi.getListing(listing.id);
      setEditingListing(full);
      navigate('/owner-post');
    } catch (error) {
      setListingsError(error.message);
    }
  };

  const refreshOwnerListings = () => {
    refreshMyListings();
    refreshCatalog();
  };

  const toggleListingStatus = async (listing) => {
    try {
      await listingsApi.setListingStatus(listing.id, listing.status === 'archived' ? 'published' : 'archived');
      refreshOwnerListings();
    } catch (error) {
      setListingsError(error.message);
    }
  };

  const deleteListing = async (listing) => {
    if (!window.confirm(`Delete "${listing.name}"? Its photos are deleted too. This can’t be undone.`)) return;
    try {
      await listingsApi.deleteListing(listing.id);
      setDetails(({ [listing.id]: removed, ...rest }) => rest);
      refreshOwnerListings();
    } catch (error) {
      setListingsError(error.message);
    }
  };

  // The owner's numbers are asked again when a listing or reservation changes.
  const onOwnerProfile = pathname === '/owner-profile';
  useEffect(() => {
    if (!owner?.token) setOwnerStats(null);
    else if (onOwnerProfile) profileApi.getOwnerStats().then(setOwnerStats).catch(() => {});
  }, [owner?.token, onOwnerProfile, myListings, ownerReservations]);

  // After a session is restored, go to `home` only from a signed-out screen; otherwise stay put.
  const afterRestore = (home) => {
    if (SIGNED_OUT_PATHS.includes(pathname)) navigate(home, { replace: true });
  };

  // Sign an owner in from a database login/register response, or from GET /api/owners/me when a saved
  // session is restored (`restored`). Owners whose credentials haven't been sent (or were rejected) go to
  // the camera step before the dashboard.
  const startOwnerSession = ({ token, owner: account, credentialsStatus, credentialsReason }, { restored = false } = {}) => {
    const { email, fullName: name, contactNumber: phone } = account;
    const needsCredentials = !CREDENTIAL_VIEW[credentialsStatus];
    // A restored session is already saved; a new log-in replaces whatever was there.
    if (!restored) {
      endPreviousSession();
      resetSessionState();
      setSession({ role: 'owner', token });
    }
    setOwner({
      id: account.id, email, name, token, needsCredentials, credentials: CREDENTIAL_VIEW[credentialsStatus],
      credentialsReason: credentialsReason ?? null,
    });
    // The saved profile (bio, address, social links, picture) comes with the account from the server.
    setOwnerProfile({ ...EMPTY_PROFILE, name, email, phone: phone ?? '', ...profileApi.profileFromAccount(account, 'owner') });
    setSignup(null);
    if (!restored) navigate(needsCredentials ? '/send-credentials' : '/owner-home');
    else if (needsCredentials) navigate('/send-credentials', { replace: true });
    else afterRestore('/owner-home');
  };

  // Sign a student in from a login response, or from GET /api/boarders/me when a session is restored.
  const startBoarderSession = ({ token, boarder: account }, { restored = false } = {}) => {
    const name = account.fullName;
    if (!restored) {
      endPreviousSession();
      resetSessionState();
      setSession({ role: 'boarder', token });
    }
    setBoarder({ email: account.email, name, token });
    // The saved profile (bio, school, social links, picture) comes with the account from the server.
    setBoarderProfile({
      ...EMPTY_PROFILE, name, email: account.email, phone: account.contactNumber ?? '',
      ...profileApi.profileFromAccount(account, 'boarder'),
    });
    setSignup(null);
    if (restored) afterRestore('/boarder-home');
    else navigate('/boarder-home');
  };

  // On start-up (including F5), restore a saved log-in: ask the server who the saved token belongs to.
  // While it checks, a loading screen is shown instead of the routes, so the route guards don't send the
  // user to the start screen first. A rejected token (401) is cleared by api/client.js; if the server
  // can't be reached, the token is kept so the next refresh can try again.
  useEffect(() => {
    const saved = getSession();
    if (!saved) return undefined;
    setSession(saved); // this tab now holds it, so a rejection below may clear it
    let cancelled = false;
    const fetchMe = { owner: ownerApi.getOwnerStatus, boarder: boarderApi.getBoarderMe }[saved.role];
    if (!fetchMe) {
      clearSession();
      setRestoring(false);
      return undefined;
    }
    fetchMe(saved.token)
      .then((me) => {
        if (cancelled) return;
        if (saved.role === 'owner') startOwnerSession({ ...me, token: saved.token }, { restored: true });
        else startBoarderSession({ ...me, token: saved.token }, { restored: true });
      })
      .catch((error) => {
        if (error?.status === 401) clearSession(); // usually done by api/client.js already
      })
      .finally(() => { if (!cancelled) setRestoring(false); });
    return () => { cancelled = true; };
    // Runs once, when the app starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Save the new account. Owners are saved in the database, signed in and sent to the camera step;
  // students are saved in the database too and go to their login screen.
  const register = (role) => async ({ email, fullName, contactNumber, password }) => {
    if (role === 'owner') {
      startOwnerSession(await ownerApi.registerOwner({ email, fullName, contactNumber, password }));
      return;
    }
    const created = await boarderApi.registerBoarder({ email, fullName, contactNumber, password });
    // Students log in next, so end both any earlier session and the one registering opened.
    if (created?.token) boarderApi.logoutBoarder(created.token);
    endPreviousSession();
    resetSessionState();
    setSignup({ role, email });
    navigate('/boarder-login');
  };

  // Password recovery for the log-in screens: the server sends (prints) a 6-digit code, checks it and saves
  // the new password. It never reveals whether an email is registered.
  const recoveryHandlers = (role) => (role === 'owner'
    ? {
      onRequestResetCode: ownerApi.requestOwnerResetCode,
      onVerifyResetCode: ownerApi.verifyOwnerResetCode,
      onResetPassword: ownerApi.resetOwnerPassword,
    }
    : {
      onRequestResetCode: boarderApi.requestBoarderResetCode,
      onVerifyResetCode: boarderApi.verifyBoarderResetCode,
      onResetPassword: boarderApi.resetBoarderPassword,
    });

  const signupFor = (role) => (signup?.role === role ? signup : null);
  const signupNotice = (role) => (signupFor(role)
    ? `Account created for ${signupFor(role).email}. Log in to continue.`
    : '');

  const boarderNav = {
    onHome: () => navigate('/boarder-home'),
    onOpenMessages: () => openBoarderMessages(),
    onOpenProfile: () => navigate('/boarder-profile'),
    onLogout: logout,
  };

  const ownerNav = {
    onHome: () => navigate('/owner-home'),
    onPost: () => openEditor(null),
    onOpenMessages: () => navigate('/owner-messages'),
    onOpenProfile: () => navigate('/owner-profile'),
    onLogout: logout,
  };

  // The student's reservations with their listing (none when it was archived or removed since).
  const reservationsView = myReservations.map((r) => ({ ...r, post: allListings.find((l) => l.id === r.listingId) }));
  const activeReservation = (listingId) => myReservations.find(
    (r) => r.listingId === listingId && (r.status === 'pending' || r.status === 'approved'));
  const approvedBoarders = ownerReservations.filter((r) => r.status === 'approved');

  // Where a signed-in user is sent instead of a log-in or register screen (e.g. with the Back button).
  let signedInHome = '/boarder-home';
  if (owner) signedInHome = owner.needsCredentials ? '/send-credentials' : '/owner-home';

  if (restoring) return <LoadingScreen message="Checking your log-in…" />;

  // The Messages badge and "new message" notice, for whoever can reach Messages.
  const badgeToken = boarder?.token ?? (owner && !owner.needsCredentials ? owner.token : undefined);

  return (
    <UnreadMessagesProvider
      token={badgeToken}
      quiet={pathname === '/boarder-messages' || pathname === '/owner-messages'}
      onOpen={() => (owner ? navigate('/owner-messages') : openBoarderMessages())}
    >
      <Routes>
        <Route
          path="/"
          element={(
            <WelcomeRoleSelect
              onSelectBoarder={() => navigate('/boarder-login')}
              onSelectOwner={() => navigate('/owner-login')}
            />
          )}
        />

        <Route element={<Guard allowed={!signedIn} redirectTo={signedInHome} />}>
        <Route
          path="/boarder-login"
          element={(
            <BoarderLogin
              initialEmail={signupFor('boarder')?.email}
              notice={signupNotice('boarder')}
              onBack={() => { setSignup(null); navigate('/'); }}
              onLogin={async ({ email, password }) => {
                startBoarderSession(await boarderApi.loginBoarder({ email, password }));
              }}
              {...recoveryHandlers('boarder')}
              onCreateAccount={() => navigate('/boarder-register')}
            />
          )}
        />

        <Route
          path="/boarder-register"
          element={(
            <BoarderRegister
              onBack={() => navigate('/')}
              onBackToLogin={() => navigate('/boarder-login')}
              onRegister={register('boarder')}
            />
          )}
        />

        <Route
          path="/owner-login"
          element={(
            <OwnerLogin
              initialEmail={signupFor('owner')?.email}
              notice={signupNotice('owner')}
              onBack={() => { setSignup(null); navigate('/'); }}
              onSubmit={async ({ email, password }) => {
                startOwnerSession(await ownerApi.loginOwner({ email, password }));
              }}
              {...recoveryHandlers('owner')}
              onCreateAccount={() => navigate('/owner-register')}
            />
          )}
        />

        <Route
          path="/owner-register"
          element={(
            <OwnerRegister
              onBack={() => navigate('/')}
              onBackToLogin={() => navigate('/owner-login')}
              onRegister={register('owner')}
            />
          )}
        />
        </Route>

        {/* Boarder screens need a logged-in boarder. */}
        <Route element={<Guard allowed={!!boarder} redirectTo="/" />}>
          <Route
            path="/boarder-home"
            element={(
              <BoarderHome
                loadListings={listingsApi.listListings}
                session={boarderSession}
                onOpenMessages={openBoarderMessages}
                onViewPost={(l) => openPost(l)}
                onOpenProfile={boarderNav.onOpenProfile}
                onLogout={logout}
              />
            )}
          />

          <Route
            path="/boarder-messages"
            element={(
              <MessagesPage
                key={activeThreadId ?? 'inbox'}
                session={boarderSession}
                nav={boarderNav}
                initialThreadId={activeThreadId ?? undefined}
                loadError={messagesError}
              />
            )}
          />

          <Route
            path="/boarder-profile"
            element={(
              <Profile
                session={boarderSession}
                nav={boarderNav}
                profile={boarderProfile}
                reservations={reservationsView}
                reservationsError={reservationsError}
                onCancelReservation={cancelReservation}
                myReviews={myReviews ?? []}
                reviewsError={reviewsError}
                onDeleteReview={(review) => deleteReview(review).catch((error) => setReviewsError(error.message))}
                ownersMessaged={ownersMessaged}
                onOpenListing={(l) => openPost(l)}
                onEditProfile={() => navigate('/boarder-edit-profile')}
              />
            )}
          />

          <Route
            path="/boarder-edit-profile"
            element={(
              <EditProfile
                session={boarderSession}
                nav={boarderNav}
                profile={boarderProfile}
                onCancel={() => navigate('/boarder-profile')}
                onChangePassword={(passwords) => profileApi.changeMyPassword('boarder', passwords)}
                onSave={async (profile, photo) => {
                  await saveProfile('boarder', setBoarderProfile, profile, photo);
                  navigate('/boarder-profile');
                }}
              />
            )}
          />

          {/* Screens about the listing opened at /listings/:id (they are left after a page refresh). */}
          <Route element={<Guard allowed={!!selectedListing} redirectTo="/boarder-home" />}>
            <Route
              path="/reservation-sent"
              element={(
                <ReservationSent
                  session={boarderSession}
                  nav={boarderNav}
                  listing={selectedListing}
                  onMessageOwner={openBoarderMessages}
                  onBackHome={() => navigate('/boarder-home')}
                />
              )}
            />
          </Route>
        </Route>

        {/* One page per listing, for students and for owners who may use the dashboard. */}
        <Route element={<Guard allowed={!!boarder || (!!owner && !owner.needsCredentials)} redirectTo="/" />}>
          <Route
            path="/listings/:id"
            element={(
              <ListingRoute
                findListing={findListing}
                onLoaded={onListingLoaded}
                onBack={() => navigate(owner ? '/owner-home' : '/boarder-home')}
                render={(listing) => (owner ? (
                  <PostDetails
                    session={ownerSession}
                    listing={listing}
                    onBack={() => navigate('/owner-home')}
                    onOpenReviews={(l) => openReviews(l)}
                    onPost={ownerNav.onPost}
                    onOpenMessages={ownerNav.onOpenMessages}
                    onOpenProfile={ownerNav.onOpenProfile}
                    onLogout={logout}
                  />
                ) : (
                  <PostDetails
                    listing={listing}
                    reservation={activeReservation(listing.id)}
                    session={boarderSession}
                    onBack={() => navigate('/boarder-home')}
                    onMessageOwner={openBoarderMessages}
                    onReserve={reserve}
                    onOpenReviews={(l) => openReviews(l)}
                    onOpenMessages={boarderNav.onOpenMessages}
                    onOpenProfile={boarderNav.onOpenProfile}
                    onLogout={logout}
                  />
                ))}
              />
            )}
          />

          <Route
            path="/listings/:id/reviews"
            element={(
              <ListingRoute
                findListing={findListing}
                onLoaded={onListingLoaded}
                onBack={() => navigate(owner ? '/owner-home' : '/boarder-home')}
                render={(listing) => (
                  <ListingReviewsPage
                    key={listing.id}
                    listing={listing}
                    session={owner ? ownerSession : boarderSession}
                    nav={owner ? ownerNav : boarderNav}
                    requestStatus={myReviewRequests[listing.id] ?? 'none'}
                    onBack={() => navigate(listingPath(listing))}
                    {...(!owner && {
                      onRequestReview: () => requestReview(listing),
                      onViewRequest: () => navigate(`${listingPath(listing)}/review-request-sent`),
                      onWriteReview: () => navigate(`${listingPath(listing)}/write-review`),
                      onDeleteReview: deleteReview,
                    })}
                  />
                )}
              />
            )}
          />
        </Route>

        {/* Students only: asking to review, writing the review, and the confirmation screens. */}
        <Route element={<Guard allowed={!!boarder} redirectTo="/" />}>
          <Route
            path="/listings/:id/review-request-sent"
            element={(
              <ListingRoute
                findListing={findListing}
                onLoaded={onListingLoaded}
                onBack={() => navigate('/boarder-home')}
                render={(listing) => (
                  <ReviewRequestSent
                    session={boarderSession}
                    nav={boarderNav}
                    listing={listing}
                    onBackToPost={() => navigate(listingPath(listing))}
                    onSeeReviews={() => navigate(`${listingPath(listing)}/reviews`)}
                  />
                )}
              />
            )}
          />

          <Route
            path="/listings/:id/write-review"
            element={(
              <ListingRoute
                findListing={findListing}
                onLoaded={onListingLoaded}
                onBack={() => navigate('/boarder-home')}
                render={(listing) => (
                  <WriteReview
                    session={boarderSession}
                    nav={boarderNav}
                    listing={listing}
                    onCancel={() => navigate(`${listingPath(listing)}/reviews`)}
                    onSubmit={(review) => submitReview(listing, review)}
                  />
                )}
              />
            )}
          />

          <Route
            path="/listings/:id/review-submitted"
            element={(
              <ListingRoute
                findListing={findListing}
                onLoaded={onListingLoaded}
                onBack={() => navigate('/boarder-home')}
                render={(listing) => {
                  if (myReviews === null) return <LoadingScreen message="Loading your review…" />;
                  const review = myReviews.find((r) => r.listingId === listing.id);
                  if (!review) return <Navigate to={`${listingPath(listing)}/reviews`} replace />;
                  return (
                    <ReviewSubmitted
                      session={boarderSession}
                      nav={boarderNav}
                      listing={listing}
                      review={review}
                      onSeeReviews={() => navigate(`${listingPath(listing)}/reviews`)}
                      onBackHome={() => navigate('/boarder-home')}
                    />
                  );
                }}
              />
            )}
          />
        </Route>

        {/* Owner screens need a logged-in owner. */}
        <Route element={<Guard allowed={!!owner} redirectTo="/" />}>
          <Route
            path="/send-credentials"
            element={(
              <SendCredentials
                rejectionReason={owner?.credentialsReason}
                uploadCredentials={(documents) => ownerApi.uploadCredentials(owner.token, documents)}
                onBack={() => {
                  endPreviousSession();
                  leaveSession('/owner-login');
                }}
                onSend={() => {
                  setOwner((o) => ({ ...o, needsCredentials: false, credentials: 'review', credentialsReason: null }));
                  navigate('/owner-credentials-review');
                }}
              />
            )}
          />

          <Route
            path="/owner-credentials-review"
            element={<CredentialsUnderReview approved={ownerApproved} onContinue={() => navigate('/owner-home')} />}
          />

          {/* An owner who still needs to send credentials can't reach the dashboard or any other owner screen. */}
          <Route element={<Guard allowed={!owner?.needsCredentials} redirectTo="/send-credentials" />}>
            <Route
              path="/owner-home"
              element={(
                <BoarderHome
                  session={ownerSession}
                  loadListings={listingsApi.listListings}
                  onViewPost={(l) => openPost(l)}
                  onPost={ownerNav.onPost}
                  onOpenMessages={ownerNav.onOpenMessages}
                  onOpenProfile={ownerNav.onOpenProfile}
                  onLogout={logout}
                />
              )}
            />

            {/* Posting (and uploading listing pictures) is allowed only once the credentials are approved. */}
            <Route element={<Guard allowed={ownerApproved} redirectTo="/owner-credentials-review" />}>
            <Route
              path="/owner-post"
              element={(
                <PostEditor
                  key={editingListing?.id ?? 'new'}
                  session={ownerSession}
                  nav={ownerNav}
                  listing={editingListing}
                  amenityOptions={amenityOptions}
                  onDiscard={() => navigate(editingListing ? '/owner-profile' : '/owner-home')}
                  onSave={async (changes) => {
                    // Details, photo removals, uploads and photo order, saved through the API.
                    const listing = await saveListingWithPhotos(changes);
                    setDetails((prev) => ({ ...prev, [listing.id]: listing }));
                    setSavedListing(listing);
                    refreshOwnerListings();
                    navigate('/post-saved');
                  }}
                />
              )}
            />
            </Route>

            <Route element={<Guard allowed={!!savedListing} redirectTo="/owner-home" />}>
              <Route
                path="/post-saved"
                element={(
                  <PostSaved
                    session={ownerSession}
                    nav={ownerNav}
                    listing={savedListing}
                    onEditAgain={(l) => openEditor(l)}
                    onViewHome={() => navigate('/owner-home')}
                  />
                )}
              />
            </Route>

            <Route
              path="/owner-messages"
              element={(
                <MessagesPage
                  session={ownerSession}
                  nav={ownerNav}
                  reviewRequestCount={ownerReviewRequests.length}
                  onViewReviewRequests={() => navigate('/owner-profile')}
                />
              )}
            />

            <Route
              path="/owner-profile"
              element={(
                <Profile
                  session={ownerSession}
                  nav={ownerNav}
                  profile={ownerProfile}
                  ownerListings={myListings}
                  listingsError={listingsError}
                  currentBoarders={approvedBoarders.map((r) => ({ name: r.boarder.name }))}
                  stats={ownerStats}
                  ownerReservations={ownerReservations}
                  reservationsError={reservationsError}
                  onAnswerReservation={answerReservation}
                  credentialsStatus={owner?.credentials ?? 'review'}
                  onEditListing={(l) => openEditor(l)}
                  onAddListing={ownerApproved ? () => openEditor(null) : undefined}
                  onToggleListingStatus={ownerApproved ? toggleListingStatus : undefined}
                  onDeleteListing={ownerApproved ? deleteListing : undefined}
                  reviewRequests={ownerReviewRequests}
                  reviewRequestsError={reviewRequestsError}
                  onAnswerReviewRequest={answerReviewRequest}
                  onEditProfile={() => navigate('/owner-edit-profile')}
                />
              )}
            />

            <Route
              path="/owner-edit-profile"
              element={(
                <EditProfile
                  session={ownerSession}
                  nav={ownerNav}
                  profile={ownerProfile}
                  onCancel={() => navigate('/owner-profile')}
                  onChangePassword={(passwords) => profileApi.changeMyPassword('owner', passwords)}
                  onSave={async (profile, photo) => {
                    await saveProfile('owner', setOwnerProfile, profile, photo);
                    navigate('/owner-profile');
                  }}
                />
              )}
            />
          </Route>
        </Route>


        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </UnreadMessagesProvider>
  );
}

export default App;
