import styles from './Profile.module.css';
import { Avatar, Screen, cx, ui } from '../shared/ui';
import ListingPhoto from '../shared/ListingPhoto';
import { CameraIcon, EditIcon, LinkIcon, MailIcon, PhoneIcon, PinIcon, PlusIcon, ShieldIcon } from '../BoarderHome/icons';
import { GENDER_LABELS, ROOM_LABELS, formatPrice } from '../BoarderHome/listings';
import { socialDisplay, socialHref } from '../../utils/socialLinks';

const RESERVATION_CHIP = {
  pending: { label: 'Waiting for owner', className: ui.chipYellow },
  approved: { label: 'Approved', className: ui.chipGreen },
  declined: { label: 'Declined', className: ui.chipRed },
  cancelled: { label: 'Cancelled', className: ui.chipGray },
};

// '2027-01-05' → 'Jan 5, 2027' (read as a local date, so it doesn't shift with the time zone).
const formatDate = (date) => new Date(`${date}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

const slotsChip = (n) =>
  n <= 0 ? { label: 'Full', className: ui.chipGray }
    : { label: `${n} slot${n === 1 ? '' : 's'} left`, className: n === 1 ? ui.chipRed : ui.chipGreen };

// An owner's listing: archived ones are hidden from the feed; published ones show their slots.
const ownListingChip = (l) => (l.status === 'archived'
  ? { label: 'Archived · hidden from Home', className: ui.chipGray }
  : slotsChip(l.slotsLeft));

const listingMeta = (l) => `Zone ${l.zone} · ${l.gender === 'mixed' ? 'Both' : GENDER_LABELS[l.gender]} · ${ROOM_LABELS[l.roomType]}`;

function Section({ title, onEdit, editLabel, children, className }) {
  return (
    <section className={cx(ui.card, className)} aria-label={title}>
      <div className={ui.cardHeader}>
        <h2 className={ui.cardTitle}>{title}</h2>
        {onEdit && (
          <button type="button" className={ui.iconButton} onClick={onEdit} aria-label={editLabel ?? `Edit ${title}`}>
            <EditIcon size={18} />
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

function InfoRow({ icon: RowIcon, label, value, action }) {
  return (
    <div className={styles.infoRow}>
      <span className={styles.infoIcon} aria-hidden="true"><RowIcon size={18} /></span>
      <span className={styles.infoText}>
        <span className={styles.infoLabel}>{label}</span>
        <span className={styles.infoValue}>{value}</span>
      </span>
      {action}
    </div>
  );
}

function ListingRow({ listing, chip, action }) {
  return (
    <div className={styles.listingRow}>
      <ListingPhoto listing={listing} className={styles.listingPhoto} rounded={14} />
      <div className={styles.listingText}>
        <p className={styles.listingName}>{listing.name}</p>
        <p className={styles.listingMeta}>{listingMeta(listing)}</p>
        <p className={styles.listingPrice}>
          {formatPrice(listing.price)} / month
          {chip && <span className={cx(ui.chip, chip.className, styles.smallChip)}>{chip.label}</span>}
        </p>
      </div>
      {action}
    </div>
  );
}

function AvatarStack({ people, label }) {
  return (
    <div className={styles.stackRow}>
      <span className={styles.stack} aria-hidden="true">
        {people.slice(0, 5).map((p) => (
          <Avatar key={p.name} name={p.name} color={p.color} size={40} className={styles.stackAvatar} />
        ))}
      </span>
      <span className={styles.stackLabel}>{label}</span>
    </div>
  );
}

export default function Profile({
  session,
  nav,
  profile,
  // Student: their reservations (newest first), with `post` = the listing when it is still visible.
  reservations = [],
  onCancelReservation,
  // Owner: pending and approved reservations for their listings.
  ownerReservations = [],
  onAnswerReservation,
  reservationsError = '',
  myReviews = [],
  ownersMessaged = [],
  onOpenListing,
  ownerListings = [],
  currentBoarders = [],
  // Owner: GET /api/owners/me/stats (null until loaded).
  stats,
  credentialsStatus = 'review',
  onEditListing,
  onAddListing,
  onToggleListingStatus,
  onDeleteListing,
  listingsError = '',
  // Owner: review requests waiting for an answer (GET /api/owners/me/review-requests).
  reviewRequests = [],
  reviewRequestsError = '',
  onAnswerReviewRequest,
  // Student: delete one of their reviews (DELETE /api/reviews/:id).
  onDeleteReview,
  reviewsError = '',
  onEditProfile,
}) {
  const isOwner = session?.role === 'owner';
  const name = profile.name;
  const boarderCount = stats?.boarders ?? 0;
  const rating = stats?.rating;

  const socials = [
    { key: 'facebook', label: 'Facebook' },
    { key: 'instagram', label: 'Instagram' },
    { key: 'messenger', label: 'Messenger' },
  ];

  return (
    <Screen session={session} nav={nav} active="profile">
      <div className={styles.coverAndHead}>
        <div className={styles.cover} aria-hidden="true">
          <span className={cx(styles.blob, styles.blobYellow)} />
          <span className={cx(styles.blob, styles.blobRed)} />
          <span className={cx(styles.blob, styles.blobBlue)} />
        </div>

        <div className={styles.head}>
          <div className={styles.avatarWrap}>
            <Avatar
              name={name}
              src={profile.photo}
              size={144}
              color={isOwner ? '#ffc72c' : '#e5383b'}
              textColor={isOwner ? '#0a0a0a' : undefined}
              className={styles.bigAvatar}
            />
            <button type="button" className={styles.changePhoto} onClick={onEditProfile} aria-label="Change profile photo">
              <CameraIcon size={18} />
            </button>
          </div>

          <div className={styles.headText}>
            <h1 className={styles.name}>{name}</h1>
            <div className={styles.chips}>
              <span className={cx(ui.chip, ui.chipBlue)}>{isOwner ? 'Boarding house owner' : 'UEP student'}</span>
              {isOwner ? (
                credentialsStatus === 'approved' ? (
                  <span className={cx(ui.chip, ui.chipGreen)}><ShieldIcon size={13} /> Verified owner</span>
                ) : (
                  <span className={cx(ui.chip, ui.chipYellow)}><ShieldIcon size={13} /> Credentials under review</span>
                )
              ) : (
                <span className={cx(ui.chip, ui.chipGreen)}>Boarder</span>
              )}
            </div>
          </div>

          <button type="button" className={cx(ui.btn, ui.btnSmall, ui.btnOutline, styles.editButton)} onClick={onEditProfile}>
            <EditIcon /> Edit profile &amp; name
          </button>
        </div>
      </div>

      <div className={styles.columns}>
        <div className={styles.mainColumn}>
          <Section title="Bio" onEdit={onEditProfile}>
            <p className={styles.bio}>{profile.bio || 'Add a short bio so others know a bit about you.'}</p>
          </Section>

          {isOwner && (
            <Section title="Reservations" className={styles.requestsSection}>
              {reservationsError && <p className={ui.fieldError} role="alert">{reservationsError}</p>}
              {ownerReservations.length === 0 ? (
                <p className={styles.muted}>No reservations yet. Students can reserve a slot from your posts.</p>
              ) : (
                <ul className={styles.requestList}>
                  {ownerReservations.map((r) => (
                    <li key={r.id} className={styles.requestRow}>
                      <div className={styles.listingText}>
                        <p className={styles.listingName}>{r.boarder.name}</p>
                        <p className={styles.listingMeta}>
                          {r.listing.name} · move in {formatDate(r.moveInDate)} · {r.boarder.contactNumber}
                        </p>
                        {r.note && <p className={styles.bio}>{r.note}</p>}
                      </div>
                      <div className={styles.rowActions}>
                        {r.status === 'pending' ? (
                          <>
                            <button
                              type="button"
                              className={cx(ui.btn, ui.btnSmall, ui.btnOutlineDanger)}
                              onClick={() => onAnswerReservation?.(r, 'declined')}
                              aria-label={`Decline ${r.boarder.name}'s reservation at ${r.listing.name}`}
                            >
                              Decline
                            </button>
                            <button
                              type="button"
                              className={cx(ui.btn, ui.btnSmall, ui.btnGreen)}
                              onClick={() => onAnswerReservation?.(r, 'approved')}
                              aria-label={`Approve ${r.boarder.name}'s reservation at ${r.listing.name}`}
                            >
                              Approve
                            </button>
                          </>
                        ) : (
                          <span className={cx(ui.chip, ui.chipGreen)}>Approved</span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )}

          {isOwner && (
            <Section title="Review requests" className={styles.requestsSection}>
              {reviewRequestsError && <p className={ui.fieldError} role="alert">{reviewRequestsError}</p>}
              {reviewRequests.length === 0 ? (
                <p className={styles.muted}>No review requests right now. Students who stayed with you can ask to leave a review.</p>
              ) : (
                <ul className={styles.requestList}>
                  {reviewRequests.map((request) => (
                    <li key={request.id} className={styles.requestRow}>
                      <div className={styles.listingText}>
                        <p className={styles.listingName}>{request.boarder.name}</p>
                        <p className={styles.listingMeta}>Wants to review {request.listing.name} · {request.when}</p>
                      </div>
                      <div className={styles.rowActions}>
                        <button
                          type="button"
                          className={cx(ui.btn, ui.btnSmall, ui.btnOutlineDanger)}
                          onClick={() => onAnswerReviewRequest?.(request, 'declined')}
                          aria-label={`Decline ${request.boarder.name}'s request to review ${request.listing.name}`}
                        >
                          Decline
                        </button>
                        <button
                          type="button"
                          className={cx(ui.btn, ui.btnSmall, ui.btnGreen)}
                          onClick={() => onAnswerReviewRequest?.(request, 'accepted')}
                          aria-label={`Accept ${request.boarder.name}'s request to review ${request.listing.name}`}
                        >
                          Accept
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )}

          {isOwner ? (
            <Section title="My boarding houses">
              {listingsError && <p className={ui.fieldError} role="alert">{listingsError}</p>}
              {ownerListings.length === 0 && <p className={styles.muted}>You haven't posted a boarding house yet.</p>}
              {ownerListings.map((listing) => (
                <ListingRow
                  key={listing.id}
                  listing={listing}
                  chip={ownListingChip(listing)}
                  action={(
                    <div className={styles.rowActions}>
                      <button
                        type="button"
                        className={cx(ui.iconButton, styles.rowEdit)}
                        onClick={() => onEditListing?.(listing)}
                        aria-label={`Edit ${listing.name}`}
                      >
                        <EditIcon size={18} />
                      </button>
                      {onToggleListingStatus && (
                        <button
                          type="button"
                          className={cx(ui.btn, ui.btnSmall, ui.btnSoft)}
                          onClick={() => onToggleListingStatus(listing)}
                          aria-label={`${listing.status === 'archived' ? 'Publish' : 'Archive'} ${listing.name}`}
                        >
                          {listing.status === 'archived' ? 'Publish' : 'Archive'}
                        </button>
                      )}
                      {onDeleteListing && (
                        <button
                          type="button"
                          className={cx(ui.btn, ui.btnSmall, ui.btnOutlineDanger)}
                          onClick={() => onDeleteListing(listing)}
                          aria-label={`Delete ${listing.name}`}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                />
              ))}
              {onAddListing && (
                <button type="button" className={cx(ui.btn, ui.btnSmall, ui.btnSoft, styles.addButton)} onClick={onAddListing}>
                  <PlusIcon size={18} /> Post another boarding house
                </button>
              )}
            </Section>
          ) : (
            <>
              <Section title="My reservations">
                {reservationsError && <p className={ui.fieldError} role="alert">{reservationsError}</p>}
                {reservations.length === 0 && (
                  <p className={styles.muted}>No reservation yet. Open a boarding house post and tap Reserve.</p>
                )}
                {reservations.map((r) => {
                  const chip = RESERVATION_CHIP[r.status];
                  const actions = (
                    <div className={styles.rowActions}>
                      {r.post && onOpenListing && (
                        <button
                          type="button"
                          className={cx(ui.btn, ui.btnSmall, ui.btnSoft)}
                          onClick={() => onOpenListing(r.post)}
                          aria-label={`View ${r.listing.name}`}
                        >
                          View post
                        </button>
                      )}
                      {(r.status === 'pending' || r.status === 'approved') && onCancelReservation && (
                        <button
                          type="button"
                          className={cx(ui.btn, ui.btnSmall, ui.btnOutlineDanger)}
                          onClick={() => onCancelReservation(r)}
                          aria-label={`Cancel your reservation at ${r.listing.name}`}
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  );
                  return (
                    <div key={r.id} className={styles.myReview}>
                      {r.post ? (
                        <ListingRow listing={r.post} chip={chip} action={actions} />
                      ) : (
                        <>
                          <p className={styles.listingName}>
                            {r.listing.name} <span className={cx(ui.chip, chip.className, styles.smallChip)}>{chip.label}</span>
                          </p>
                          {actions}
                        </>
                      )}
                      <p className={styles.listingMeta}>Move in {formatDate(r.moveInDate)}</p>
                    </div>
                  );
                })}
              </Section>

              <Section title="My reviews">
                {reviewsError && <p className={ui.fieldError} role="alert">{reviewsError}</p>}
                {myReviews.length === 0 ? (
                  <p className={styles.muted}>
                    You have not left a review yet. Open a boarding house post and tap Review to ask the owner for permission.
                  </p>
                ) : (
                  myReviews.map((review) => (
                    <div key={review.id} className={styles.myReview}>
                      <p className={styles.listingName}>
                        {review.listing.name} · <span aria-label={`${review.rating} out of 5 stars`}>{'★'.repeat(review.rating)}</span>
                      </p>
                      <p className={styles.bio}>{review.text}</p>
                      <p className={styles.listingMeta}>{review.when}</p>
                      {onDeleteReview && (
                        <button
                          type="button"
                          className={cx(ui.btn, ui.btnSmall, ui.btnOutlineDanger, styles.addButton)}
                          onClick={() => onDeleteReview(review)}
                          aria-label={`Delete your review of ${review.listing.name}`}
                        >
                          Delete review
                        </button>
                      )}
                    </div>
                  ))
                )}
              </Section>
            </>
          )}
        </div>

        <div className={styles.sideColumn}>
          {isOwner && (
            <section className={cx(ui.card, styles.stats)} aria-label="Stats">
              <div className={styles.stat}><span className={styles.statValue}>{stats?.listings ?? ownerListings.length}</span><span className={styles.statLabel}>Listings</span></div>
              <div className={styles.stat}><span className={styles.statValue}>{boarderCount}</span><span className={styles.statLabel}>Boarders</span></div>
              <div className={styles.stat}><span className={cx(styles.statValue, styles.statRed)}>{rating ? rating.toFixed(1) : '–'}</span><span className={styles.statLabel}>Rating</span></div>
            </section>
          )}

          <Section title="Details" onEdit={onEditProfile}>
            <InfoRow icon={MailIcon} label="Email" value={profile.email || '—'} />
            <InfoRow icon={PhoneIcon} label="Contact" value={profile.phone || '—'} />
            {isOwner
              ? <InfoRow icon={PinIcon} label="Address" value={profile.address || '—'} />
              : <InfoRow icon={PinIcon} label="School" value={profile.school || '—'} />}
          </Section>

          <Section title="Socials" onEdit={onEditProfile}>
            {socials.map(({ key, label }) => {
              const href = socialHref(key, profile[key]);
              return (
                <InfoRow
                  key={key}
                  icon={LinkIcon}
                  label={label}
                  value={href ? (
                    <a
                      className={styles.socialLink}
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${name} on ${label}: ${socialDisplay(href)} (opens in a new tab)`}
                    >
                      {socialDisplay(href)}
                    </a>
                  ) : `Add your ${label}${key === 'messenger' ? ' link' : ''}`}
                  action={href ? (
                    <span className={cx(ui.chip, ui.chipSoftGreen, styles.smallChip)}>Connected</span>
                  ) : (
                    <button type="button" className={cx(ui.chip, styles.addChip)} onClick={onEditProfile}>
                      Add<span className={ui.visuallyHidden}> {label}</span>
                    </button>
                  )}
                />
              );
            })}
          </Section>

          {isOwner ? (
            <Section title="Current boarders">
              <AvatarStack people={currentBoarders} label={`${boarderCount} students staying`} />
            </Section>
          ) : (
            <Section title="Owners messaged">
              {ownersMessaged.length
                ? <AvatarStack people={ownersMessaged} label={`${ownersMessaged.length} owner${ownersMessaged.length === 1 ? '' : 's'}`} />
                : <p className={styles.muted}>No conversations yet.</p>}
            </Section>
          )}
        </div>
      </div>
    </Screen>
  );
}
