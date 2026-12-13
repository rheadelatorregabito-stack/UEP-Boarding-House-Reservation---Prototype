import { useEffect, useId, useRef, useState } from 'react';
import styles from './PostEditor.module.css';
import { Screen, cx, ui } from '../shared/ui';
import ListingPhoto from '../shared/ListingPhoto';
import {
  CheckIcon, CloseIcon, EditIcon, HomeIcon, MinusIcon, PinIcon, PlusIcon, ShieldIcon, UploadIcon,
} from '../BoarderHome/icons';
import { GENDER_LABELS, ROOM_LABELS } from '../BoarderHome/listings';

// Shown until the amenity list arrives from GET /api/amenities (all of these exist there).
const BASE_AMENITIES = ['Free WiFi', 'Own CR', 'Cooking area', 'Aircon', 'Laundry area', 'Parking'];
const MAX_PHOTOS = 10; // the server's limit per listing
const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // the server's limit per photo
const PHOTO_TYPES = /^image\/(jpeg|png|webp)$/;
const DEFAULT_TOTAL_SLOTS = 12;
const DEFAULT_PALETTE = { sky: '#cfe3ff', body: '#ffffff', roof: '#e5383b' };

let photoKey = 0;
const nextPhotoKey = () => { photoKey += 1; return `photo-${photoKey}`; };

const GENDER_OPTIONS = [
  { value: 'boys', label: 'Boys only' },
  { value: 'girls', label: 'Girls only' },
  { value: 'mixed', label: 'Both' },
];
const ROOM_OPTIONS = [
  { value: 'studio', label: 'Studio' },
  { value: 'shared', label: 'Not studio' },
];
const ZONE_OPTIONS = [1, 2, 3].map((z) => ({ value: z, label: `ZONE ${z}` }));

const GENDER_TAG = { girls: styles.tagPink, boys: styles.tagBlue, mixed: styles.tagGreen };

const formFrom = (listing) => ({
  name: listing?.name ?? '',
  address: listing?.address ?? (listing?.area ? `${listing.area}, Catarman, Northern Samar` : ''),
  price: listing?.price ? String(listing.price) : '',
  totalSlots: listing?.totalSlots ?? DEFAULT_TOTAL_SLOTS,
  slotsLeft: listing?.slotsLeft ?? DEFAULT_TOTAL_SLOTS,
  gender: listing?.gender ?? 'girls',
  roomType: listing?.roomType ?? 'shared',
  zone: listing?.zone ?? 1,
  description: listing?.description ?? '',
  amenities: listing?.amenities ?? [],
  // Saved photos ({ id, url }) from the listing's details; new ones get { file, url } when picked.
  photos: (listing?.photoItems ?? []).map((p) => ({ ...p, key: nextPhotoKey() })),
});

// Image description for the editor's photo list; the first picture is the cover.
const uploadLabel = (i, count) => (i === 0 ? `Cover, upload 1 of ${count}` : `Upload ${i + 1} of ${count}`);

// Server messages name the field they are about; these are the editor's own field names.
const FORM_FIELDS = ['name', 'address', 'price', 'description'];

const validate = (f) => {
  const price = Number(f.price.replace(/[^\d]/g, ''));
  return {
    name: f.name.trim() ? '' : 'Enter the boarding house name.',
    address: f.address.trim() ? '' : 'Enter the address.',
    price: !f.price.trim() ? 'Enter the monthly price.' : price < 300 || price > 50000 ? 'Enter a price between ₱300 and ₱50,000.' : '',
    description: f.description.trim().length >= 20 ? '' : 'Describe the place in at least 20 characters.',
  };
};

function Segmented({ label, options, value, onChange }) {
  const labelId = useId();
  return (
    <div className={ui.field}>
      <span id={labelId} className={ui.label}>{label}</span>
      <div className={ui.options} role="radiogroup" aria-labelledby={labelId}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            className={cx(ui.option, value === o.value && ui.optionSelected)}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/* Post or edit a boarding house. onSave({ id, fields, photos, removedPhotoIds, onCreated }) saves it
   through the API (App.js → src/api/saveListing.js) and may reject with an error the form shows. */
export default function PostEditor({ session, nav, listing, amenityOptions: serverAmenities = [], onDiscard, onSave }) {
  const id = useId();
  const fileRef = useRef(null);
  const [form, setForm] = useState(() => formFrom(listing));
  const [errors, setErrors] = useState({});
  const [photoError, setPhotoError] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [removedPhotoIds, setRemovedPhotoIds] = useState([]);
  // Set once a new listing exists on the server, so saving again updates it instead of posting it twice.
  const [createdId, setCreatedId] = useState(null);
  const isEditing = Boolean(listing);

  // Previews of picked files use object URLs; free them when the editor closes.
  const objectUrls = useRef([]);
  useEffect(() => () => objectUrls.current.forEach((url) => URL.revokeObjectURL?.(url)), []);

  const amenityOptions = [...new Set([...(serverAmenities.length ? serverAmenities : BASE_AMENITIES), ...form.amenities])];

  const update = (patch) => setForm((prev) => ({ ...prev, ...patch }));
  const setText = (key) => (e) => {
    update({ [key]: e.target.value });
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  // Picked files are only previewed here; they are uploaded when the post is saved.
  const addPhotos = (e) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    const room = MAX_PHOTOS - form.photos.length;
    const typed = files.filter((f) => PHOTO_TYPES.test(f.type));
    const valid = typed.filter((f) => f.size <= MAX_PHOTO_BYTES);
    setPhotoError(
      typed.length < files.length ? 'Only JPG, PNG and WebP pictures can be added.'
        : valid.length < typed.length ? `Each photo must be smaller than ${MAX_PHOTO_BYTES / 1024 / 1024} MB.`
          : valid.length > room ? `You can upload up to ${MAX_PHOTOS} photos.` : '',
    );
    const added = valid.slice(0, Math.max(room, 0)).map((file) => {
      const url = URL.createObjectURL?.(file) ?? '';
      if (url) objectUrls.current.push(url);
      return { key: nextPhotoKey(), file, url };
    });
    if (added.length) setForm((prev) => ({ ...prev, photos: [...prev.photos, ...added].slice(0, MAX_PHOTOS) }));
  };

  const removePhoto = (photo) => {
    if (photo.id) setRemovedPhotoIds((prev) => [...prev, photo.id]);
    update({ photos: form.photos.filter((p) => p.key !== photo.key) });
  };

  // The first photo is the cover shown on the Home feed.
  const makeCover = (photo) => update({ photos: [photo, ...form.photos.filter((p) => p.key !== photo.key)] });

  const onDrop = (e) => {
    e.preventDefault();
    addPhotos({ target: { files: e.dataTransfer.files, value: '' } });
  };

  const toggleAmenity = (a) =>
    update({ amenities: form.amenities.includes(a) ? form.amenities.filter((x) => x !== a) : [...form.amenities, a] });

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const next = validate(form);
    setErrors(next);
    setFormError('');
    const firstInvalid = Object.keys(next).find((k) => next[k]);
    if (firstInvalid) {
      document.getElementById(`${id}-${firstInvalid}`)?.focus();
      return;
    }
    setSaving(true);
    try {
      await onSave?.({
        id: listing?.id ?? createdId,
        fields: {
          name: form.name.trim(),
          address: form.address.trim(),
          price: Number(form.price.replace(/[^\d]/g, '')),
          totalSlots: form.totalSlots,
          slotsLeft: form.slotsLeft,
          gender: form.gender,
          roomType: form.roomType,
          zone: form.zone,
          description: form.description.trim(),
          amenities: form.amenities,
          distance: listing?.distance ?? '',
        },
        photos: form.photos.map((p) => (p.id ? { id: p.id } : { file: p.file })),
        removedPhotoIds,
        onCreated: setCreatedId,
      });
    } catch (error) {
      if (FORM_FIELDS.includes(error?.field)) {
        setErrors((prev) => ({ ...prev, [error.field]: error.message }));
        document.getElementById(`${id}-${error.field}`)?.focus();
      } else {
        setFormError(error?.message || 'We couldn’t save your post. Please try again.');
      }
      setSaving(false);
    }
  };

  const previewListing = { photos: form.photos.map((p) => p.url).filter(Boolean), palette: listing?.palette ?? DEFAULT_PALETTE };
  const slotsLabel = form.slotsLeft <= 0 ? 'Full' : `${form.slotsLeft} slot${form.slotsLeft === 1 ? '' : 's'} left`;
  const slotsTone = form.slotsLeft <= 0 ? ui.chipGray : form.slotsLeft === 1 ? ui.chipRed : ui.chipGreen;

  return (
    <Screen session={session} nav={nav} active="post">
      <div>
        <h1 className={ui.pageTitle}>{isEditing ? 'Edit your boarding house' : 'Post your boarding house'}</h1>
        <p className={styles.subtitle}>Add details, edit slots &amp; price, set zone and room type, and upload photos.</p>
      </div>

      <div className={styles.layout}>
        <form className={styles.form} onSubmit={handleSubmit} noValidate>
          <h2 className={styles.sectionTitle}>Photos</h2>
          <button
            type="button"
            className={styles.dropzone}
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={onDrop}
          >
            <UploadIcon size={34} />
            <span className={styles.dropTitle}>Click to upload photos or drag them here</span>
            <span className={styles.dropHint}>JPG, PNG or WebP · up to {MAX_PHOTOS} photos, 5 MB each · the first is the cover</span>
          </button>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={addPhotos} />
          {photoError && <p className={ui.fieldError} role="alert">{photoError}</p>}

          {form.photos.length > 0 && (
            <ul className={styles.uploaded} aria-label="Uploaded photos">
              {form.photos.map((photo, i) => (
                <li key={photo.key} className={styles.uploadedItem}>
                  <img src={photo.url} alt={uploadLabel(i, form.photos.length)} className={styles.uploadedImg} />
                  {i === 0 ? (
                    <span className={styles.coverBadge}>Cover</span>
                  ) : (
                    <button type="button" className={styles.coverButton} onClick={() => makeCover(photo)}
                      aria-label={`Make photo ${i + 1} the cover`}>
                      Make cover
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.removePhoto}
                    onClick={() => removePhoto(photo)}
                    aria-label={`Remove photo ${i + 1}`}
                  >
                    <CloseIcon size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {[
            { key: 'name', label: 'Boarding house name', icon: HomeIcon, placeholder: "e.g. Sampaguita Girls' Boarding House" },
            { key: 'address', label: 'Address', icon: PinIcon, placeholder: 'Brgy., Catarman, Northern Samar', autoComplete: 'street-address' },
          ].map(({ key, label, icon: FieldIcon, ...rest }) => (
            <div key={key} className={ui.field}>
              <label htmlFor={`${id}-${key}`} className={ui.label}>{label}</label>
              <div className={cx(ui.inputWrap, errors[key] && styles.invalid)}>
                <FieldIcon size={20} />
                <input id={`${id}-${key}`} className={ui.input} value={form[key]} onChange={setText(key)}
                  aria-invalid={Boolean(errors[key])} {...rest} />
              </div>
              {errors[key] && <p className={ui.fieldError}>{errors[key]}</p>}
            </div>
          ))}

          <div className={styles.twoCol}>
            <div className={ui.field}>
              <label htmlFor={`${id}-price`} className={ui.label}>Price per month (₱)</label>
              <div className={cx(ui.inputWrap, errors.price && styles.invalid)}>
                <EditIcon size={20} />
                <span className={styles.peso} aria-hidden="true">₱</span>
                <input id={`${id}-price`} className={ui.input} inputMode="numeric" value={form.price}
                  onChange={setText('price')} placeholder="1,800" aria-invalid={Boolean(errors.price)} />
              </div>
              {errors.price && <p className={ui.fieldError}>{errors.price}</p>}
            </div>

            <div className={ui.field}>
              <span className={ui.label} id={`${id}-slots`}>Available slots (of {form.totalSlots} total)</span>
              <div className={cx(ui.inputWrap, styles.stepper)} role="group" aria-labelledby={`${id}-slots`}>
                <button type="button" className={styles.stepMinus} aria-label="One fewer slot"
                  disabled={form.slotsLeft <= 0} onClick={() => update({ slotsLeft: form.slotsLeft - 1 })}>
                  <MinusIcon size={18} />
                </button>
                <output className={styles.stepValue} aria-live="polite">{form.slotsLeft}</output>
                <button type="button" className={styles.stepPlus} aria-label="One more slot"
                  disabled={form.slotsLeft >= form.totalSlots} onClick={() => update({ slotsLeft: form.slotsLeft + 1 })}>
                  <PlusIcon size={18} />
                </button>
              </div>
            </div>
          </div>

          <Segmented label="Gender allowed" options={GENDER_OPTIONS} value={form.gender} onChange={(gender) => update({ gender })} />
          <Segmented label="Room type" options={ROOM_OPTIONS} value={form.roomType} onChange={(roomType) => update({ roomType })} />
          <Segmented label="Location" options={ZONE_OPTIONS} value={form.zone} onChange={(zone) => update({ zone })} />

          <div className={ui.field}>
            <label htmlFor={`${id}-description`} className={ui.label}>Description</label>
            <div className={cx(ui.inputWrap, ui.textareaWrap, errors.description && styles.invalid)}>
              <textarea id={`${id}-description`} className={ui.textarea} value={form.description}
                onChange={setText('description')} maxLength={800}
                placeholder="Who is it for, what's in each room, how far from UEP…" />
            </div>
            {errors.description && <p className={ui.fieldError}>{errors.description}</p>}
          </div>

          <div className={ui.field}>
            <span className={ui.label}>Amenities</span>
            <div className={ui.toggleChips}>
              {amenityOptions.map((a) => {
                const on = form.amenities.includes(a);
                return (
                  <button key={a} type="button" aria-pressed={on} className={cx(ui.toggleChip, on && ui.toggleChipOn)}
                    onClick={() => toggleAmenity(a)}>
                    {on && <CheckIcon size={13} />} {a}
                  </button>
                );
              })}
            </div>
          </div>

          {formError && <p className={ui.fieldError} role="alert">{formError}</p>}

          <div className={styles.actions}>
            <button type="button" className={cx(ui.btn, ui.btnOutlineDanger)} onClick={onDiscard} disabled={saving}>Discard</button>
            <button type="submit" className={cx(ui.btn, ui.btnGreen, styles.save)} disabled={saving} aria-busy={saving}>
              <CheckIcon size={20} /> {saving ? 'Saving…' : 'Save Post'}
            </button>
          </div>
        </form>

        <aside className={styles.preview} aria-label="Live preview">
          <p className={styles.previewLabel}>Live preview</p>
          <div className={styles.previewCard}>
            <ListingPhoto listing={previewListing} className={styles.previewPhoto} rounded={0} />
            <div className={styles.previewBody}>
              <p className={styles.previewName}>{form.name.trim() || 'Your boarding house name'}</p>
              <div className={styles.previewChips}>
                <span className={cx(styles.tag, GENDER_TAG[form.gender])}>{GENDER_LABELS[form.gender]}</span>
                <span className={cx(styles.tag, form.roomType === 'studio' ? styles.tagYellow : styles.tagGray)}>
                  {ROOM_LABELS[form.roomType]}
                </span>
                <span className={cx(ui.chip, slotsTone)}>{slotsLabel}</span>
              </div>
            </div>
          </div>
          <p className={cx(ui.notice, styles.previewNotice)}>
            <ShieldIcon size={20} />
            Your post appears on every user’s Home feed after your credentials are approved.
          </p>
        </aside>
      </div>
    </Screen>
  );
}
