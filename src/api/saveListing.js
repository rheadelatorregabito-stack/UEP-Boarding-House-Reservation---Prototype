/* Saving the post editor takes several API calls: save the details, remove the photos the owner took out,
   upload the new ones, then put them in the order shown in the editor (the first one is the cover). */

import {
  createListing, deleteListingPhoto, getListing, reorderListingPhotos, updateListing, uploadListingPhotos,
} from './listings';

/* id               the listing being edited, or null for a new one
   fields           the details (see createListing)
   photos           the editor's photos in order: { id } for photos already saved, { file } for new ones
   removedPhotoIds  saved photos the owner removed
   onCreated(id)    called as soon as a new listing exists, so a failed photo upload can be retried as an
                    edit instead of creating the listing twice
   Returns the saved listing with all its photos. */
export async function saveListingWithPhotos({ id, fields, photos = [], removedPhotoIds = [], onCreated }) {
  let listingId = id;
  if (listingId) {
    await updateListing(listingId, fields);
  } else {
    listingId = (await createListing(fields)).listing.id;
    onCreated?.(listingId);
  }

  for (const photoId of removedPhotoIds) await deleteListingPhoto(listingId, photoId);

  const files = photos.filter((p) => p.file).map((p) => p.file);
  if (files.length) {
    const kept = new Set(photos.filter((p) => p.id).map((p) => p.id));
    const { photos: saved } = await uploadListingPhotos(listingId, files);
    // The server adds new photos at the end, in upload order; put them where the owner placed them.
    const newIds = saved.map((p) => p.id).filter((photoId) => !kept.has(photoId));
    const wanted = photos.map((p) => p.id ?? newIds.shift());
    if (wanted.some((photoId, i) => photoId !== saved[i]?.id)) await reorderListingPhotos(listingId, wanted);
  } else if (photos.length > 1) {
    await reorderListingPhotos(listingId, photos.map((p) => p.id));
  }

  return (await getListing(listingId)).listing;
}
