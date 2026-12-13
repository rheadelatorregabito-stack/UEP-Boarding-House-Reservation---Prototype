import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as adminApi from '../../api/admin';
import { CheckIcon, CloseIcon } from '../BoarderHome/icons';
import { FilterChips, SectionState, StatusChip, formatDate } from './adminUi';
import styles from './Admin.module.css';

const FILTERS = [
  { value: 'pending', label: 'Waiting' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'approved', label: 'Approved' },
  { value: 'none', label: 'Not sent' },
  { value: 'all', label: 'All' },
];
const SUMMARY = [
  { key: 'pending', label: 'Pending', tone: 'statBlue' },
  { key: 'approved', label: 'Approved', tone: 'statGreen' },
  { key: 'rejected', label: 'Rejected', tone: 'statRed' },
];
const EMPTY = {
  pending: 'No owners are waiting for review. New submissions appear here.',
  rejected: 'No rejected owners.',
  approved: 'No approved owners yet.',
  none: 'Every owner has sent their credentials.',
  all: 'No owner accounts yet.',
};
const DOCUMENTS = [
  { type: 'valid_id', label: 'Valid ID' },
  { type: 'business_permit', label: 'Business Permit' },
];
const QUICK_REASONS = [
  'The photo is blurry or too dark to read.',
  'The document is expired.',
  'The name does not match the account.',
  'This is not the required document.',
];
const REASON_MIN = 5;
const REASON_MAX = 500;

/* Owner credential review: filter owners by status, look at both documents, approve, or reject with a
   reason the owner will see. The filter is kept in the URL (?status=), so a refresh keeps it. */
export default function CredentialReview({ onApiError, onPendingCount, onOwnerDecided, refreshKey = 0 }) {
  const [params, setParams] = useSearchParams();
  const filter = FILTERS.some((f) => f.value === params.get('status')) ? params.get('status') : 'pending';
  const [data, setData] = useState(null); // { owners, counts }
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [viewer, setViewer] = useState(null); // { src, label, owner }

  useEffect(() => {
    let live = true;
    setError('');
    adminApi.listOwners(filter)
      .then((result) => {
        if (!live) return;
        setData(result);
        onPendingCount?.(result.counts.pending);
      })
      .catch((err) => { if (live && !onApiError(err)) setError(err.message); });
    return () => { live = false; };
  }, [filter, reloadKey, refreshKey, onApiError, onPendingCount]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  const decided = (owner, decision) => {
    if (owner.credentialsStatus === 'pending') onOwnerDecided?.(); // the tab badge drops at once
    setMessage(decision === 'approved'
      ? `${owner.fullName} was approved. Their listings can now appear in the feed.`
      : `${owner.fullName} was rejected. They will see your reason and can send new photos.`);
    reload();
  };

  return (
    <section aria-labelledby="credentials-title" className={styles.section}>
      <div className={styles.sectionHead}>
        <div>
          <h1 id="credentials-title" className={styles.sectionTitle}>Owner credential review</h1>
          <p className={styles.sectionText}>Check each owner&apos;s Valid ID and Business Permit before they can post boarding houses.</p>
        </div>
        <FilterChips
          label="Filter owners by credential status"
          value={filter}
          onChange={(value) => { setMessage(''); setParams(value === 'pending' ? {} : { status: value }); }}
          options={FILTERS.map((f) => ({ ...f, count: data?.counts?.[f.value] }))}
        />
      </div>

      {/* Totals, styled like the stat card on an owner's profile. */}
      <section className={styles.stats} aria-label="Owner totals">
        {SUMMARY.map(({ key, label, tone }) => (
          <div key={key} className={styles.stat}>
            <span className={`${styles.statValue} ${styles[tone]}`}>{data?.counts?.[key] ?? '–'}</span>
            <span className={styles.statLabel}>{label}</span>
          </div>
        ))}
      </section>

      <p className={styles.toast} role="status">{message}</p>

      {error ? (
        <SectionState kind="error" onRetry={reload}>{error}</SectionState>
      ) : !data ? (
        <SectionState kind="loading">Loading owners…</SectionState>
      ) : data.owners.length === 0 ? (
        <SectionState kind="empty">{EMPTY[filter]}</SectionState>
      ) : (
        <ul className={styles.list}>
          {data.owners.map((owner) => (
            <OwnerCard key={owner.id} owner={owner} onApiError={onApiError} onDecided={decided} onView={setViewer} />
          ))}
        </ul>
      )}

      {viewer && <PhotoViewer {...viewer} onClose={() => setViewer(null)} />}
    </section>
  );
}

function OwnerCard({ owner, onApiError, onDecided, onView }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState({ message: '', field: '' });
  const hasDocuments = owner.credentialsStatus !== 'none';
  const last = owner.lastDecision;

  const decide = async (decision) => {
    if (decision === 'rejected' && reason.trim().length < REASON_MIN) {
      setError({ message: `Write a reason of at least ${REASON_MIN} characters. The owner will see it.`, field: 'reason' });
      return;
    }
    setBusy(true);
    setError({ message: '', field: '' });
    try {
      await adminApi.decideCredentials(owner.id, { decision, reason: decision === 'rejected' ? reason.trim() : '' });
      setRejecting(false);
      setReason('');
      onDecided(owner, decision);
    } catch (err) {
      if (!onApiError(err)) setError({ message: err.message, field: err.field || '' });
    } finally {
      setBusy(false);
    }
  };

  const reasonId = `reason-${owner.id}`;
  return (
    <li className={styles.card}>
      <div className={styles.cardTop}>
        <div>
          <h2 className={styles.cardTitle}>{owner.fullName}</h2>
          <p className={styles.meta}>{owner.email} · {owner.contactNumber}</p>
          <p className={styles.meta}>
            Registered {formatDate(owner.registeredAt)}
            {owner.submittedAt && <> · Sent {formatDate(owner.submittedAt)}</>}
            {' · '}{owner.listingCount} {owner.listingCount === 1 ? 'listing' : 'listings'}
          </p>
        </div>
        <StatusChip status={owner.credentialsStatus} />
      </div>

      {hasDocuments ? (
        <div className={styles.photos}>
          {DOCUMENTS.map((doc) => (
            // A new upload from the same owner gets a new key, so its photo is downloaded again.
            <CredentialPhoto key={`${doc.type}-${owner.submittedAt}`} owner={owner} doc={doc}
              info={owner.documents.find((d) => d.documentType === doc.type)} onView={onView} onApiError={onApiError} />
          ))}
        </div>
      ) : (
        <p className={styles.muted}>This owner hasn&apos;t sent their Valid ID and Business Permit yet. There is nothing to review.</p>
      )}

      {last && (
        <p className={`${styles.decision} ${last.decision === 'rejected' ? styles.decisionRejected : ''}`}>
          <strong>Last decision: {last.decision === 'approved' ? 'Approved' : 'Rejected'}</strong>
          {' '}by {last.adminName ?? 'an admin'} on {formatDate(last.decidedAt)}
          {last.reason && <><br />Reason: “{last.reason}”</>}
        </p>
      )}

      {hasDocuments && !rejecting && (
        <div className={styles.actions}>
          <button type="button" className={`${styles.btn} ${styles.btnGreen}`} disabled={busy || owner.credentialsStatus === 'approved'}
            onClick={() => decide('approved')} aria-label={`Approve ${owner.fullName}`}>
            <CheckIcon size={18} /> Approve
          </button>
          <button type="button" className={`${styles.btn} ${styles.btnDanger}`} disabled={busy || owner.credentialsStatus === 'rejected'}
            onClick={() => { setRejecting(true); setError({ message: '', field: '' }); }} aria-label={`Reject ${owner.fullName}`}>
            <CloseIcon size={18} /> Reject
          </button>
        </div>
      )}

      {rejecting && (
        <form className={styles.rejectForm} onSubmit={(e) => { e.preventDefault(); decide('rejected'); }}>
          <label htmlFor={reasonId} className={styles.label}>Reason for rejecting (the owner will see this)</label>
          <div className={styles.quickReasons} role="group" aria-label="Common reasons">
            {QUICK_REASONS.map((text) => (
              <button key={text} type="button" className={styles.quickReason} onClick={() => setReason(text)}>{text}</button>
            ))}
          </div>
          <textarea id={reasonId} className={`${styles.textarea} ${error.field === 'reason' ? styles.inputError : ''}`}
            value={reason} maxLength={REASON_MAX} rows={3} onChange={(e) => setReason(e.target.value)}
            aria-invalid={error.field === 'reason'} aria-describedby={`${reasonId}-count`}
            placeholder="e.g. The business permit photo is blurry. Please retake it in good light." />
          <span id={`${reasonId}-count`} className={styles.counter}>{reason.trim().length}/{REASON_MAX}</span>
          {error.message && <p className={styles.error} role="alert">{error.message}</p>}
          <div className={styles.actions}>
            <button type="button" className={`${styles.btn} ${styles.btnOutline}`} onClick={() => { setRejecting(false); setError({ message: '', field: '' }); }}>
              Cancel
            </button>
            <button type="submit" className={`${styles.btn} ${styles.btnDangerSolid}`} disabled={busy || reason.trim().length < REASON_MIN}>
              {busy ? 'Rejecting…' : 'Confirm rejection'}
            </button>
          </div>
        </form>
      )}

      {!rejecting && error.message && <p className={styles.error} role="alert">{error.message}</p>}
    </li>
  );
}

/* One credential photo, downloaded with the admin token. Click to see it full size. */
function CredentialPhoto({ owner, doc, info, onView, onApiError }) {
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let url = '';
    let live = true;
    adminApi.credentialPhotoUrl(owner.id, doc.type)
      .then((u) => { url = u; if (live) setSrc(u); })
      .catch((err) => { if (live && !onApiError(err)) setFailed(true); });
    return () => { live = false; if (url.startsWith('blob:')) URL.revokeObjectURL(url); };
  }, [owner.id, doc.type, onApiError]);

  return (
    <figure className={styles.photo}>
      {src ? (
        <button type="button" className={styles.photoButton} onClick={() => onView({ src, label: doc.label, owner: owner.fullName })}
          aria-label={`View ${owner.fullName}'s ${doc.label} full size`}>
          <img src={src} alt={`${owner.fullName}'s ${doc.label}`} />
          <span className={styles.zoomHint} aria-hidden="true">Click to zoom</span>
        </button>
      ) : (
        <div className={styles.photoEmpty}>{failed ? 'No photo file (sample account)' : 'Loading photo…'}</div>
      )}
      <figcaption>
        <strong>{doc.label}</strong>
        {info && <span>{info.width} × {info.height}px</span>}
      </figcaption>
    </figure>
  );
}

function PhotoViewer({ src, label, owner, onClose }) {
  const closeRef = useRef(null);
  const [zoomed, setZoomed] = useState(false); // fit to the window, or the photo's real size with scrolling
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div className={styles.viewerBackdrop} onClick={onClose}>
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
      <div className={styles.viewer} role="dialog" aria-modal="true" aria-label={`${owner}: ${label}`} onClick={(e) => e.stopPropagation()}>
        <div className={styles.viewerHead}>
          <strong>{owner} · {label}</strong>
          <div className={styles.actions}>
            <button type="button" className={`${styles.btn} ${styles.btnSoft} ${styles.btnSmall}`} aria-pressed={zoomed}
              onClick={() => setZoomed((z) => !z)}>
              {zoomed ? 'Fit to screen' : 'Zoom in'}
            </button>
            <button ref={closeRef} type="button" className={`${styles.btn} ${styles.btnOutline} ${styles.btnSmall}`} onClick={onClose}>
              <CloseIcon size={16} /> Close
            </button>
          </div>
        </div>
        <div className={`${styles.viewerStage} ${zoomed ? styles.viewerZoomed : ''}`}>
          {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
          <img src={src} alt={`${owner}'s ${label}, full size`} onClick={() => setZoomed((z) => !z)} />
        </div>
      </div>
    </div>
  );
}
