/* In-memory stand-in for the listings API (jest.mock('./api/listings')). It keeps the server's rules
   (server/routes/listings.js): the feed shows published listings of approved owners, only approved owners
   may post, and owners may change only their own listings. Data matches database/seed.sql. */

import { getSession } from '../client';
import { __ownerApproved, __ownerIdForToken, __ownerName } from '../owners';

const { toListing } = jest.requireActual('../listings');

const AMENITIES = [
  'Free WiFi', 'Own CR', 'Shared CR', 'Cooking area', 'Kitchenette', 'Water 24/7', 'Study tables', 'Lockers',
  'Laundry area', 'Aircon', 'Mini-ref', 'Security guard', 'Meals available', 'Garden', 'Parking',
  'Curfew 9 PM', 'Curfew 10 PM', 'Curfew 11 PM', 'No curfew',
];

// Owner 1 is Lourdes Cabal in the fake owners API; the other sample owners exist only here (approved).
const OTHER_OWNERS = { 101: 'Ramon Abella', 102: 'Junrey Tan', 103: 'Ligaya Reyes', 104: 'Lola Dizon', 105: 'Paolo Garcia' };

const SEED = [
  [1, 'sampaguita', "Sampaguita Girls' Boarding House", 'Brgy. Rawis', 1, 'girls', 'shared', 1800, 12, 3, '400 m from UEP', 4.5, 4,
    ['Free WiFi', 'Own CR', 'Cooking area', 'Water 24/7', 'Curfew 10 PM', 'Study tables']],
  [1, 'sampaguita-annex', 'Sampaguita Annex', 'Brgy. Rawis', 2, 'mixed', 'studio', 2200, 6, 2, null, null, 0,
    ['Free WiFi', 'Own CR', 'Cooking area']],
  [101, 'villa-marites', 'Villa Marites Rooms', 'Near UEP Main Gate', 2, 'mixed', 'studio', 2500, 8, 1, '150 m from UEP', 4.5, 2,
    ['Free WiFi', 'Own CR', 'Kitchenette', 'Water 24/7', 'Curfew 11 PM', 'Aircon']],
  [102, 'kuya-jun', "Kuya Jun's Bunkhouse", 'Brgy. Dalakit', 3, 'boys', 'shared', 1200, 20, 6, '900 m from UEP', 4, 1,
    ['Free WiFi', 'Shared CR', 'Cooking area', 'Laundry area', 'Curfew 10 PM', 'Lockers']],
  [103, 'casa-ligaya', 'Casa Ligaya Dormitory', 'Brgy. Narra', 1, 'girls', 'studio', 3000, 10, 0, '600 m from UEP', 5, 2,
    ['Free WiFi', 'Own CR', 'Security guard', 'Water 24/7', 'Curfew 9 PM', 'Study tables']],
  [104, 'bahay-ni-lola', 'Bahay ni Lola Rooms', 'Brgy. Cervantes', 2, 'mixed', 'shared', 1500, 14, 4, '1.2 km from UEP', 5, 1,
    ['Free WiFi', 'Shared CR', 'Meals available', 'Garden', 'Curfew 10 PM', 'Study tables']],
  // Owner 2 (Pedro Cruz) has not sent credentials, so this published listing must stay off the feed.
  [2, null, 'Cruz Bedspace', 'Brgy. Dalakit', 1, 'boys', 'shared', 1500, 4, 4, null, null, 0, []],
  [105, 'palm-studio', 'Palm Studio Apartments', 'Brgy. Poblacion', 3, 'mixed', 'studio', 3500, 6, 2, '1 km from UEP', 5, 1,
    ['Free WiFi', 'Own CR', 'Aircon', 'Mini-ref', 'No curfew', 'Parking']],
];

let listings = [];
let nextId = 1;
let nextPhotoId = 1;

export function __resetFakeListings() {
  nextId = 1;
  nextPhotoId = 1;
  listings = SEED.map(([ownerId, slug, name, area, zone, gender, roomType, price, totalSlots, slotsLeft, distance, rating, reviewCount, amenities]) => ({
    id: nextId++, ownerId, slug, name, address: `${area}, Catarman, Northern Samar`, area, zone, gender, roomType, price,
    totalSlots, slotsLeft, distance, description: `${name} near UEP.`, status: 'published', rating, reviewCount,
    amenities, photos: [], createdAt: nextId,
  }));
}
__resetFakeListings();

const fail = (status, message, field) => Promise.reject(Object.assign(new Error(message), { status, ...(field && { field }) }));
const approved = (ownerId) => __ownerApproved(ownerId) ?? Boolean(OTHER_OWNERS[ownerId]);
const isPublic = (l) => l.status === 'published' && approved(l.ownerId);
const currentOwner = () => __ownerIdForToken(getSession()?.token);

const apiShape = (l, withPhotos = false) => ({
  id: l.id, slug: l.slug, name: l.name, address: l.address, area: l.area, zone: l.zone, gender: l.gender,
  roomType: l.roomType, price: l.price, totalSlots: l.totalSlots, slotsLeft: l.slotsLeft, distance: l.distance,
  description: l.description, status: l.status, isPublic: isPublic(l), rating: l.rating, reviewCount: l.reviewCount,
  owner: { id: l.ownerId, name: __ownerName(l.ownerId) ?? OTHER_OWNERS[l.ownerId], since: 2023 },
  amenities: l.amenities, coverPhoto: l.photos[0]?.url ?? null, photoCount: l.photos.length,
  ...(withPhotos && { photos: l.photos }),
});
const view = (l, withPhotos) => toListing(apiShape(l, withPhotos));

const GENDER_WORDS = { boys: 'boys only', girls: 'girls only', mixed: 'boys & girls' };
const matches = (l, q) => q.toLowerCase().split(/\s+/).filter(Boolean).every((word) => {
  const digits = word.replace(/[₱,]/g, '');
  if (/^\d+$/.test(digits) && Number(digits) >= 100) return l.price <= Number(digits);
  return [l.name, `zone ${l.zone}`, l.area, __ownerName(l.ownerId) ?? OTHER_OWNERS[l.ownerId], GENDER_WORDS[l.gender],
    l.roomType === 'studio' ? 'studio' : 'shared room'].join(' ').toLowerCase().includes(word);
});
const SORTS = {
  'price-asc': (a, b) => a.price - b.price,
  'price-desc': (a, b) => b.price - a.price,
  rating: (a, b) => (b.rating ?? 0) - (a.rating ?? 0),
  slots: (a, b) => b.slotsLeft - a.slotsLeft,
  newest: (a, b) => b.createdAt - a.createdAt,
};

export async function listListings({
  q = '', gender = '', roomType = '', minPrice = '', maxPrice = '', zones = '', sort = 'price-asc', page = 1, limit = 12,
} = {}) {
  const zoneList = String(zones).split(',').filter(Boolean).map(Number);
  const found = listings.filter(isPublic).filter((l) => matches(l, q)
    && (!gender || l.gender === gender)
    && (!roomType || (roomType === 'studio' ? l.roomType === 'studio' : l.roomType === 'shared'))
    && (minPrice === '' || l.price >= Number(minPrice))
    && (maxPrice === '' || l.price <= Number(maxPrice))
    && (!zoneList.length || zoneList.includes(l.zone)))
    .sort(SORTS[sort] ?? SORTS['price-asc']);
  const zoneCounts = {};
  listings.filter(isPublic).forEach((l) => { zoneCounts[l.zone] = (zoneCounts[l.zone] ?? 0) + 1; });
  return {
    listings: found.slice((page - 1) * limit, page * limit).map((l) => view(l)),
    total: found.length, page, limit, pages: Math.max(Math.ceil(found.length / limit), 1), zoneCounts,
  };
}

export async function getListing(id) {
  const l = listings.find((x) => x.id === Number(id));
  if (!l || (!isPublic(l) && l.ownerId !== currentOwner())) {
    return fail(404, 'This listing isn’t available. It may have been removed or archived.');
  }
  return { listing: view(l, true) };
}

export const getAmenities = async () => AMENITIES;

export async function getMyListings() {
  const ownerId = currentOwner();
  if (!ownerId) return fail(401, 'Please log in again.');
  return listings.filter((l) => l.ownerId === ownerId).sort(SORTS.newest).map((l) => view(l));
}

function canWrite(id) {
  const ownerId = currentOwner();
  if (!ownerId) return fail(401, 'Please log in again.');
  if (!approved(ownerId)) return fail(403, 'Your credentials must be approved by the admin before you can post or edit listings.');
  if (id === undefined) return { ownerId };
  const l = listings.find((x) => x.id === Number(id));
  if (!l) return fail(404, 'Listing not found.');
  if (l.ownerId !== ownerId) return fail(403, 'This listing belongs to another owner.');
  return { ownerId, listing: l };
}

const fieldsOf = (f) => ({
  name: f.name, address: f.address, area: f.address.split(',')[0].trim(), zone: f.zone, gender: f.gender,
  roomType: f.roomType, price: f.price, totalSlots: f.totalSlots, slotsLeft: f.slotsLeft,
  distance: f.distance || null, description: f.description, amenities: f.amenities ?? [],
});

export async function createListing(fields) {
  const ok = canWrite();
  if (ok instanceof Promise) return ok;
  const l = {
    id: nextId++, ownerId: ok.ownerId, slug: null, status: 'published', rating: null, reviewCount: 0, photos: [],
    createdAt: Date.now() + nextId, ...fieldsOf(fields),
  };
  listings.push(l);
  return { listing: view(l, true) };
}

export async function updateListing(id, fields) {
  const ok = canWrite(id);
  if (ok instanceof Promise) return ok;
  Object.assign(ok.listing, fieldsOf(fields));
  return { listing: view(ok.listing, true) };
}

export async function setListingStatus(id, status) {
  const ok = canWrite(id);
  if (ok instanceof Promise) return ok;
  ok.listing.status = status;
  return { listing: view(ok.listing) };
}

export async function deleteListing(id) {
  const ok = canWrite(id);
  if (ok instanceof Promise) return ok;
  listings = listings.filter((l) => l !== ok.listing);
  return { ok: true };
}

export async function uploadListingPhotos(id, files) {
  const ok = canWrite(id);
  if (ok instanceof Promise) return ok;
  if (ok.listing.photos.length + files.length > 10) return fail(400, 'A listing can have up to 10 photos.');
  files.forEach(() => {
    const photoId = nextPhotoId++;
    ok.listing.photos.push({ id: photoId, url: `/api/listings/${id}/photos/${photoId}` });
  });
  return { photos: ok.listing.photos };
}

export async function deleteListingPhoto(id, photoId) {
  const ok = canWrite(id);
  if (ok instanceof Promise) return ok;
  ok.listing.photos = ok.listing.photos.filter((p) => p.id !== photoId);
  return { photos: ok.listing.photos };
}

export async function reorderListingPhotos(id, photoIds) {
  const ok = canWrite(id);
  if (ok instanceof Promise) return ok;
  ok.listing.photos = photoIds.map((photoId) => ok.listing.photos.find((p) => p.id === photoId));
  return { photos: ok.listing.photos };
}

export const { photoSrc } = jest.requireActual('../listings');

/* Used by the fake reviews API (./reviews.js). */
export const __listingInfo = (id) => {
  const l = listings.find((x) => x.id === Number(id));
  return l ? { id: l.id, name: l.name, slug: l.slug, ownerId: l.ownerId, slotsLeft: l.slotsLeft, isPublic: isPublic(l) } : null;
};

// Used by the reservations fake: approving takes a slot, cancelling gives it back.
export const __changeSlots = (id, by) => {
  const l = listings.find((x) => x.id === Number(id));
  if (l) l.slotsLeft = Math.min(Math.max(l.slotsLeft + by, 0), l.totalSlots);
};

// Used by the messages fake: what the auto-reply answers from (null when the listing isn't public).
export const __listingDetails = (id) => {
  const l = listings.find((x) => x.id === Number(id));
  return l && isPublic(l) ? { ...l, owner: OTHER_OWNERS[l.ownerId] ?? __ownerName(l.ownerId) } : null;
};

// Used by the profile fake: the listing numbers on the owner's profile.
export const __ownerStats = (ownerId) => {
  const mine = listings.filter((l) => l.ownerId === ownerId);
  const reviewCount = mine.reduce((sum, l) => sum + l.reviewCount, 0);
  const stars = mine.reduce((sum, l) => sum + (l.rating || 0) * l.reviewCount, 0);
  return { listings: mine.length, reviewCount, rating: reviewCount ? stars / reviewCount : null };
};
