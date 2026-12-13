import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import * as adminApi from '../../api/admin';
import { SectionState } from './adminUi';
import styles from './Admin.module.css';

/* System stats: headline counts from GET /api/admin/stats, as stat tiles. A tile whose table doesn't
   exist yet (reservations, Phase 3) says so instead of showing 0. */
export default function SystemStats({ onApiError }) {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    adminApi.getAdminStats()
      .then(setStats)
      .catch((err) => { if (!onApiError(err)) setError(err.message); })
      .finally(() => setLoading(false));
  }, [onApiError]);

  useEffect(() => { load(); }, [load]);

  return (
    <section aria-labelledby="stats-title" className={styles.section}>
      <div className={styles.sectionHead}>
        <div>
          <h1 id="stats-title" className={styles.sectionTitle}>System stats</h1>
          <p className={styles.sectionText}>
            {stats ? `Updated ${new Date(stats.generatedAt).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}.` : 'Counts from the database.'}
          </p>
        </div>
        <button type="button" className={`${styles.btn} ${styles.btnOutline}`} onClick={load} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {error ? (
        <SectionState kind="error" onRetry={load}>{error}</SectionState>
      ) : !stats ? (
        <SectionState kind="loading">Loading stats…</SectionState>
      ) : (
        <div className={styles.tiles}>
          <Tile title="Owners" value={stats.owners.total} rows={[
            ['Approved', stats.owners.approved],
            ['Waiting for review', stats.owners.pending],
            ['Rejected', stats.owners.rejected],
            ['No credentials sent', stats.owners.none],
          ]} action={stats.owners.pending > 0 && <Link to="/admin/credentials" className={styles.tileLink}>Review {stats.owners.pending} waiting</Link>} />
          <Tile title="Students" value={stats.students.total} rows={[]} note="Registered student accounts." />
          {stats.listings ? (
            <Tile title="Listings" value={stats.listings.total} rows={[
              ['Published', stats.listings.published],
              ['Hidden', stats.listings.archived],
            ]} />
          ) : <Tile title="Listings" note="Not set up on this server yet." />}
          {stats.reviews ? (
            <Tile title="Reviews" value={stats.reviews.total} rows={[
              ['Average rating', stats.reviews.average === null ? '—' : `${stats.reviews.average} ★`],
              ['Review requests waiting', stats.reviews.pendingRequests],
            ]} />
          ) : <Tile title="Reviews" note="Not set up on this server yet." />}
          {stats.reservations ? (
            <Tile title="Reservations" value={stats.reservations.total} rows={[['Pending', stats.reservations.pending]]} />
          ) : <Tile title="Reservations" note="Not tracked yet. Reservations move to the database in Phase 3." />}
        </div>
      )}
    </section>
  );
}

function Tile({ title, value, rows = [], note, action }) {
  return (
    <article className={styles.tile} aria-label={title}>
      <h2 className={styles.tileTitle}>{title}</h2>
      {value !== undefined && <p className={styles.tileValue}>{value}</p>}
      {rows.length > 0 && (
        <dl className={styles.tileRows}>
          {rows.map(([label, n]) => (
            <div key={label} className={styles.tileRow}><dt>{label}</dt><dd>{n}</dd></div>
          ))}
        </dl>
      )}
      {note && <p className={styles.muted}>{note}</p>}
      {action}
    </article>
  );
}
