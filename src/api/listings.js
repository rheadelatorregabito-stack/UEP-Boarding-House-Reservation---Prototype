/* Listing, photo and amenity calls to the Boardease API (server/routes/listings.js). Owner calls send the
   logged-in owner's token (auth: true). Every listing is passed through toListing(), so the screens get
   one shape whether it came from the feed, the details route or the owner's own list. */

import { API_URL, request } from './client';
import { paletteFor } from '../components/BoarderHome/listings';

// Photo URLs from the server are paths like /api/listings/3/photos/12.
export const photoSrc = (url) => (/^(https?:|blob:|data:)/.test(url) ? url : `${API_URL}${url}`);

/* API listing → the shape the screens use.
   key        text key used by the reviews and messages screens until they move to the database
              (Phases 4–5): the sample listings' slug ('sampaguita', ...) or 'listing-<id>'
   owner      the owner's name (ownerId / ownerSince hold the rest)
   photos     image URLs, cover first (the feed has only the cover; details have them all)
   photoItems { id, url } for each photo, from details (used by the post editor) */
export function toListing(api) {
  return {
    ...api,
    key: api.slug || `listing-${api.id}`,
    owner: api.owner?.name ?? '',
    ownerId: api.owner?.id,
    ownerSince: api.owner?.since,
    // The owner's profile picture and social links (Edit profile), shown on the listing page.
    ownerAvatar: api.owner?.avatarUrl ? photoSrc(api.owner.avatarUrl) : null,
    ownerLinks: { facebook: api.owner?.facebook, instagram: api.owner?.instagram, messenger: api.owner?.messenger },
    rating: api.rating ?? 0,
    photos: api.photos ? api.photos.map((p) => photoSrc(p.url)) : (api.coverPhoto ? [photoSrc(api.coverPhoto)] : []),
    photoItems: api.photos?.map((p) => ({ id: p.id, url: photoSrc(p.url) })),
    palette: paletteFor(api),
  };
}

const withListing = (data) => ({ ...data, listing: toListing(data.listing) });

const queryString = (params = {}) => {
  const entries = Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null);
  return entries.length ? `?${new URLSearchParams(entries).toString()}` : '';
};

/* The public feed. params: q, gender, roomType, minPrice, maxPrice, zones ('1,3'), sort, page, limit.
   Returns { listings, total, page, pages, limit, zoneCounts }. */
export async function listListings(params) {
  const data = await request(`/listings${queryString(params)}`);
  return { ...data, listings: data.listings.map(toListing) };
}

// Details with every photo. An owner's token also opens their own archived listings.
export const getListing = async (id) => withListing(await request(`/listings/${id}`, { auth: true }));

export const getAmenities = async () => (await request('/amenities')).amenities;

export async function getMyListings() {
  const data = await request('/owners/me/listings', { auth: true });
  return data.listings.map(toListing);
}

/* fields: name, address, zone, gender, roomType, price, totalSlots, slotsLeft, description, amenities,
   and optionally distance. */
export const createListing = async (fields) =>
  withListing(await request('/listings', { method: 'POST', auth: true, json: fields }));

export const updateListing = async (id, fields) =>
  withListing(await request(`/listings/${id}`, { method: 'PUT', auth: true, json: fields }));

export const setListingStatus = async (id, status) =>
  withListing(await request(`/listings/${id}/status`, { method: 'PATCH', auth: true, json: { status } }));

export const deleteListing = (id) => request(`/listings/${id}`, { method: 'DELETE', auth: true });

// Each returns the listing's photos afterwards, in order: { photos: [{ id, url, width, height }] }.
export function uploadListingPhotos(id, files) {
  const body = new FormData();
  files.forEach((file) => body.append('photos', file));
  return request(`/listings/${id}/photos`, { method: 'POST', auth: true, body });
}

export const deleteListingPhoto = (id, photoId) =>
  request(`/listings/${id}/photos/${photoId}`, { method: 'DELETE', auth: true });

export const reorderListingPhotos = (id, photoIds) =>
  request(`/listings/${id}/photos/order`, { method: 'PATCH', auth: true, json: { photoIds } });
