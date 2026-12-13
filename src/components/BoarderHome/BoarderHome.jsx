import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import styles from './BoarderHome.module.css';
import ListingCard from './ListingCard';
import FilterDrawer from './FilterDrawer';
import BoarderTopBar from '../BoarderTopBar/BoarderTopBar';
import { ChevronDownIcon, FilterIcon, LockIcon, SearchIcon } from './icons';
import {
  DEFAULT_FILTERS,
  SORT_OPTIONS,
  countActiveFilters,
  feedParams,
  pluralize,
} from './listings';

const PAGE_SIZE = 12;
const SEARCH_DELAY_MS = 250; // wait for a pause in typing before asking the server

/* `value`, but only after it has stopped changing for `delay` ms. */
function useDebounced(value, delay) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/* The feed (Home) for students and owners. Listings come from the server, already searched, filtered,
   sorted and paged: loadListings(params) is GET /api/listings (src/api/listings.js → listListings). */
export default function BoarderHome({
  session,
  subtitle,
  loadListings,
  onLogout,
  onOpenMessages,
  onOpenProfile,
  onPost,
  onViewPost,
}) {
  // session.approved (owners): the admin approved their credentials (owner_credentials, both 'approved').
  const { role = 'boarder', email, name, photo, approved = false } = session ?? {};
  const isOwner = role === 'owner';
  const searchId = useId();
  const sortId = useId();
  const resultsHeadingRef = useRef(null);

  const [query, setQuery] = useState('');
  const [sort, setSort] = useState(SORT_OPTIONS[0].value);
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const searchQuery = useDebounced(query, SEARCH_DELAY_MS);
  const params = useMemo(() => feedParams(filters, searchQuery, sort), [filters, searchQuery, sort]);

  // status: 'loading' | 'ready' | 'error'. `listings` holds every page loaded so far.
  const [feed, setFeed] = useState({ listings: [], total: 0, page: 1, pages: 1, zoneCounts: {}, status: 'loading', error: '' });
  const [reloadKey, setReloadKey] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);

  // First page again whenever the search, filters or sort change.
  useEffect(() => {
    let live = true;
    setFeed((f) => ({ ...f, status: 'loading', error: '' }));
    loadListings({ ...params, page: 1, limit: PAGE_SIZE })
      .then((data) => { if (live) setFeed({ ...data, status: 'ready', error: '' }); })
      .catch((error) => { if (live) setFeed((f) => ({ ...f, status: 'error', error: error.message })); });
    return () => { live = false; };
  }, [params, loadListings, reloadKey]);

  const showMore = async () => {
    setLoadingMore(true);
    try {
      const data = await loadListings({ ...params, page: feed.page + 1, limit: PAGE_SIZE });
      setFeed((f) => {
        const seen = new Set(f.listings.map((l) => l.id));
        return { ...data, listings: [...f.listings, ...data.listings.filter((l) => !seen.has(l.id))], status: 'ready', error: '' };
      });
    } catch (error) {
      setFeed((f) => ({ ...f, error: error.message }));
    } finally {
      setLoadingMore(false);
    }
  };

  // The filter panel's "Show N results" asks the server how many listings the draft filters match.
  const countResults = useCallback(
    (draftFilters) => loadListings({ ...feedParams(draftFilters, searchQuery, sort), limit: 1 }).then((data) => data.total),
    [loadListings, searchQuery, sort],
  );

  const visibleListings = feed.listings;
  const zoneCounts = feed.zoneCounts ?? {};

  const activeFilterCount = countActiveFilters(filters);

  const handleSearch = (e) => {
    e.preventDefault();
    // Results already update as you type; Search jumps to them (useful on small screens).
    resultsHeadingRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    resultsHeadingRef.current?.focus({ preventScroll: true });
  };

  const clearAll = () => {
    setQuery('');
    setFilters(DEFAULT_FILTERS);
  };

  return (
    <div className={styles.screen}>
      <BoarderTopBar
        role={role}
        email={email}
        name={name}
        photo={photo}
        subtitle={subtitle}
        active="home"
        onOpenMessages={onOpenMessages}
        onOpenProfile={onOpenProfile}
        onPost={onPost}
        onLogout={onLogout}
      />

      <main className={styles.page}>
        <section className={styles.hero} aria-labelledby={`${searchId}-title`}>
          <span className={`${styles.blob} ${styles.blobYellow}`} aria-hidden="true" />
          <span className={`${styles.blob} ${styles.blobRed}`} aria-hidden="true" />
          <span className={`${styles.blob} ${styles.blobBlue}`} aria-hidden="true" />

          <h1 id={`${searchId}-title`} className={styles.heroTitle}>
            {isOwner ? 'Find a boarding house near UEP' : 'Find your next boarding house'}
          </h1>
          <p className={styles.heroText}>
            {isOwner
              ? 'Scroll through listings, compare prices, and check each post. Use filters to narrow by gender, price, room type and zone.'
              : 'Scroll through listings, compare prices, message owners and reserve your slot. Filter by gender, price, room type and zone.'}
          </p>

          <form className={styles.searchRow} role="search" onSubmit={handleSearch}>
            <label htmlFor={searchId} className={styles.searchBox}>
              <span className={styles.searchIcon}><SearchIcon /></span>
              <span className={styles.visuallyHidden}>Search boarding houses</span>
              <input
                id={searchId}
                type="search"
                className={styles.searchInput}
                placeholder="Search by name, price or location"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoComplete="off"
              />
            </label>

            <button
              type="button"
              className={styles.filtersButton}
              onClick={() => setFiltersOpen(true)}
              aria-haspopup="dialog"
              aria-label={activeFilterCount ? `Filters, ${activeFilterCount} active` : 'Filters'}
            >
              <FilterIcon /> Filters
              {activeFilterCount > 0 && (
                <span className={styles.filtersBadge} aria-hidden="true">{activeFilterCount}</span>
              )}
            </button>

            <button type="submit" className={styles.searchButton}>Search</button>
          </form>
        </section>

        {/* Only while the owner's credentials are under review: once approved, the banner goes away. */}
        {isOwner && !approved && (
          <p className={styles.viewOnlyBanner} role="status">
            <LockIcon size={22} />
            Your credentials are under review. You can browse boarding houses for now; posting your own unlocks
            once the admin approves your account.
          </p>
        )}

        <section className={styles.results} aria-labelledby={`${sortId}-results`}>
          <div className={styles.resultsHeader}>
            <h2 id={`${sortId}-results`} ref={resultsHeadingRef} tabIndex={-1} className={styles.resultsTitle}>
              Boarding houses for you
            </h2>

            <div className={styles.resultsMeta}>
              <span className={styles.resultsCount} aria-live="polite">
                {feed.status === 'loading' ? 'Loading…' : pluralize(feed.total, 'listing')}
              </span>

              <label htmlFor={sortId} className={styles.sort}>
                <span>Sort:</span>
                <select
                  id={sortId}
                  className={styles.sortSelect}
                  value={sort}
                  onChange={(e) => setSort(e.target.value)}
                >
                  {SORT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
                <span className={styles.sortChevron}><ChevronDownIcon /></span>
              </label>
            </div>
          </div>

          {feed.status === 'error' && visibleListings.length === 0 ? (
            <div className={styles.empty} role="alert">
              <p className={styles.emptyTitle}>Couldn’t load boarding houses</p>
              <p className={styles.emptyText}>{feed.error}</p>
              <button type="button" className={styles.emptyButton} onClick={() => setReloadKey((k) => k + 1)}>
                Try again
              </button>
            </div>
          ) : feed.status === 'loading' && visibleListings.length === 0 ? (
            <div className={styles.empty} aria-busy="true">
              <p className={styles.emptyTitle}>Loading boarding houses…</p>
            </div>
          ) : visibleListings.length > 0 ? (
            <>
              <ul className={styles.grid} aria-busy={feed.status === 'loading'}>
                {visibleListings.map((listing) => (
                  <li key={listing.id} className={styles.gridItem}>
                    <ListingCard listing={listing} onMessage={onOpenMessages} onView={onViewPost} viewOnly={isOwner} />
                  </li>
                ))}
              </ul>
              {feed.error && <p className={styles.emptyText} role="alert">{feed.error}</p>}
              {visibleListings.length < feed.total && (
                <div className={styles.more}>
                  <button type="button" className={styles.emptyButton} onClick={showMore} disabled={loadingMore}>
                    {loadingMore ? 'Loading…' : `Show more (${feed.total - visibleListings.length} left)`}
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className={styles.empty}>
              <p className={styles.emptyTitle}>No boarding houses match your search</p>
              <p className={styles.emptyText}>Try a different name or price, or loosen your filters.</p>
              <button type="button" className={styles.emptyButton} onClick={clearAll}>
                Clear search and filters
              </button>
            </div>
          )}
        </section>
      </main>

      <footer className={styles.footer}>
        © UEP Boarding House Reservation · Catarman, Northern Samar
      </footer>

      <FilterDrawer
        open={filtersOpen}
        filters={filters}
        zoneCounts={zoneCounts}
        countResults={countResults}
        onApply={(next) => {
          setFilters(next);
          setFiltersOpen(false);
        }}
        onClose={() => setFiltersOpen(false)}
      />
    </div>
  );
}
