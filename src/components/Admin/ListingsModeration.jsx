import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as adminApi from '../../api/admin';
import { photoSrc } from '../../api/listings';
import { HomeIcon, SearchIcon, StarIcon } from '../BoarderHome/icons';
import { FilterChips, SectionState, StatusChip, formatDate, formatPeso } from './adminUi';
import styles from './Admin.module.css';

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'published', label: 'Published' },
  { value: 'archived', label: 'Hidden' },
];

const visibility = (l) => {
  if (l.status === 'archived') return 'archived';
  return l.owner.approved ? 'public' : 'ownerUnapproved';
};

/* Listings moderation: every listing, any owner. Hide (archive) or restore (publish) a listing, and read
   or remove its reviews. Search and filter are kept in the URL (?q=, ?status=). */
export default function ListingsModeration({ onApiError }) {
  const [params, setParams] = useSearchParams();
  const status = FILTERS.some((f) => f.value === params.get('status')) ? params.get('status') : 'all';
  const q = params.get('q') ?? '';
  const [search, setSearch] = useState(q);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  const setParam = useCallback((key, value, fallback) => setParams((prev) => {
    const next = new URLSearchParams(prev);
    if (!value || value === fallback) next.delete(key); else next.set(key, value);
    return next;
  }, { replace: true }), [setParams]);

  // Search as the admin types, a moment after they stop.
  useEffect(() => {
    const timer = setTimeout(() => { if (search.trim() !== q) setParam('q', search.trim()); }, 300);
    return () => clearTimeout(timer);
  }, [search, q, setParam]);

  useEffect(() => {
    let live = true;
    setError('');
    adminApi.listAdminListings({ status, q })
      .then((result) => { if (live) setData(result); })
      .catch((err) => { if (live && !onApiError(err)) setError(err.message); });
    return () => { live = false; };
  }, [status, q, reloadKey, onApiError]);

  const changeStatus = async (listing, next) => {
    if (next === 'archived' && !window.confirm(`Hide "${listing.name}" from students? The owner can still see it.`)) return;
    try {
      await adminApi.setAdminListingStatus(listing.id, next);
      setMessage(next === 'archived' ? `"${listing.name}" is hidden from the feed.` : `"${listing.name}" is published again.`);
      reload();
    } catch (err) {
      if (!onApiError(err)) setMessage(err.message);
    }
  };

  return (
    <section aria-labelledby="listings-title" className={styles.section}>
      <div className={styles.sectionHead}>
        <div>
          <h1 id="listings-title" className={styles.sectionTitle}>Listings moderation</h1>
          <p className={styles.sectionText}>Hide a listing that breaks the rules, restore it, or remove an abusive review.</p>
        </div>
      </div>

      <div className={styles.toolbar}>
        <label className={`${styles.inputWrap} ${styles.search}`}>
          <SearchIcon size={18} />
          <span className={styles.visuallyHidden}>Search listings</span>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, area or owner" />
        </label>
        <FilterChips label="Filter listings by status" value={status}
          onChange={(value) => { setMessage(''); setParam('status', value, 'all'); }}
          options={FILTERS.map((f) => ({ ...f, count: data?.counts?.[f.value] }))} />
      </div>

      <p className={styles.toast} role="status">{message}</p>

      {error ? (
        <SectionState kind="error" onRetry={reload}>{error}</SectionState>
      ) : !data ? (
        <SectionState kind="loading">Loading listings…</SectionState>
      ) : data.listings.length === 0 ? (
        <SectionState kind="empty">{q ? `No listings match "${q}".` : 'No listings in this list.'}</SectionState>
      ) : (
        <ul className={styles.list}>
          {data.listings.map((listing) => (
            <ListingRow key={listing.id} listing={listing} onChangeStatus={changeStatus} onApiError={onApiError} onChanged={reload} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ListingRow({ listing, onChangeStatus, onApiError, onChanged }) {
  const [open, setOpen] = useState(false);
  const [reviews, setReviews] = useState(null);
  const [error, setError] = useState('');

  const loadReviews = useCallback(() => {
    setError('');
    adminApi.listAdminListingReviews(listing.id)
      .then(setReviews)
      .catch((err) => { if (!onApiError(err)) setError(err.message); });
  }, [listing.id, onApiError]);

  useEffect(() => { if (open) loadReviews(); }, [open, loadReviews]);

  const removeReview = async (review) => {
    if (!window.confirm(`Remove ${review.author}'s review? This can't be undone.`)) return;
    try {
      await adminApi.deleteAdminReview(review.id);
      loadReviews();
      onChanged();
    } catch (err) {
      if (!onApiError(err)) setError(err.message);
    }
  };

  const panelId = `reviews-${listing.id}`;
  return (
    <li className={styles.card}>
      <div className={styles.listingRow}>
        <div className={styles.thumb} aria-hidden="true">
          {listing.coverPhoto ? <img src={photoSrc(listing.coverPhoto)} alt="" /> : <HomeIcon size={26} />}
        </div>
        <div className={styles.listingInfo}>
          <h2 className={styles.cardTitle}>{listing.name}</h2>
          <p className={styles.meta}>{listing.area} · {formatPeso(listing.price)}/month · Posted {formatDate(listing.createdAt)}</p>
          <p className={styles.meta}>
            Owner: {listing.owner.name}
            {' · '}
            {listing.rating === null ? 'No reviews yet' : (
              <span><StarIcon size={14} /> {listing.rating} ({listing.reviewCount} {listing.reviewCount === 1 ? 'review' : 'reviews'})</span>
            )}
          </p>
        </div>
        <div className={styles.listingSide}>
          <StatusChip status={visibility(listing)} />
          <div className={styles.actions}>
            <button type="button" className={`${styles.btn} ${styles.btnOutline}`} aria-expanded={open} aria-controls={panelId}
              onClick={() => setOpen((o) => !o)}>
              {open ? 'Hide reviews' : `Reviews (${listing.reviewCount})`}
            </button>
            {listing.status === 'published' ? (
              <button type="button" className={`${styles.btn} ${styles.btnDanger}`} onClick={() => onChangeStatus(listing, 'archived')}
                aria-label={`Hide ${listing.name}`}>Hide</button>
            ) : (
              <button type="button" className={`${styles.btn} ${styles.btnGreen}`} onClick={() => onChangeStatus(listing, 'published')}
                aria-label={`Restore ${listing.name}`}>Restore</button>
            )}
          </div>
        </div>
      </div>

      {open && (
        <div id={panelId} className={styles.reviewPanel}>
          {error ? <p className={styles.error} role="alert">{error}</p>
            : !reviews ? <p className={styles.muted} role="status">Loading reviews…</p>
              : reviews.length === 0 ? <p className={styles.muted}>No reviews for this listing.</p>
                : (
                  <ul className={styles.reviewList}>
                    {reviews.map((r) => (
                      <li key={r.id} className={styles.reviewItem}>
                        <div>
                          <p className={styles.reviewHead}>
                            <strong>{r.author}</strong> · <span aria-label={`${r.rating} out of 5 stars`}>{'★'.repeat(r.rating)}</span> · {formatDate(r.createdAt)}
                          </p>
                          <p className={styles.reviewBody}>{r.body}</p>
                          {r.tags.length > 0 && <p className={styles.meta}>Tags: {r.tags.join(', ')}</p>}
                        </div>
                        <button type="button" className={`${styles.btn} ${styles.btnDanger} ${styles.btnSmall}`} onClick={() => removeReview(r)}
                          aria-label={`Remove ${r.author}'s review`}>Remove</button>
                      </li>
                    ))}
                  </ul>
                )}
        </div>
      )}
    </li>
  );
}
