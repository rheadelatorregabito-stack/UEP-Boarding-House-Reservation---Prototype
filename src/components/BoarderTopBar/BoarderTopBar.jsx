import { useState } from 'react';
import styles from './BoarderTopBar.module.css';
import { badgeText, useUnreadMessages } from '../../notifications/UnreadMessages';
import { HomeIcon, MessageIcon, PlusSquareIcon, UserIcon } from '../BoarderHome/icons';

const FALLBACK_NAMES = { boarder: 'Boarder', owner: 'Owner' };
const SUBTITLES = { boarder: 'UEP student', owner: 'Boarding house owner' };

// "juan.delacruz@uep.edu.ph" → "Juan Delacruz"
export const nameFromEmail = (email = '') =>
  email
    .split('@')[0]
    .split(/[._\-+]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');

export const displayNameFor = ({ name, email, role = 'boarder' } = {}) =>
  name?.trim() || nameFromEmail(email) || FALLBACK_NAMES[role];

const NAV_ITEMS = {
  boarder: [
    { key: 'home', label: 'Home', icon: HomeIcon },
    { key: 'messages', label: 'Messages', icon: MessageIcon },
    { key: 'profile', label: 'Profile', icon: UserIcon },
  ],
  owner: [
    { key: 'home', label: 'Home', icon: HomeIcon },
    { key: 'post', label: 'Post', icon: PlusSquareIcon },
    { key: 'messages', label: 'Messages', icon: MessageIcon },
    { key: 'profile', label: 'Profile', icon: UserIcon },
  ],
};

/* The account badge: the profile picture when there is one, otherwise the first letter of the name.
   A picture that fails to load (deleted, offline) falls back to the letter too. */
function AccountAvatar({ photo, displayName, isOwner }) {
  const [failedSrc, setFailedSrc] = useState(null);
  const className = `${styles.avatar} ${isOwner ? styles.avatarOwner : ''}`;
  if (photo && failedSrc !== photo) {
    return (
      <img
        key={photo}
        className={`${className} ${styles.avatarPhoto}`}
        src={photo}
        alt=""
        onError={() => setFailedSrc(photo)}
      />
    );
  }
  return <span className={className} aria-hidden="true">{displayName.charAt(0).toUpperCase()}</span>;
}

export default function BoarderTopBar({
  role = 'boarder',
  email,
  name,
  photo,
  subtitle = SUBTITLES[role],
  active = 'home',
  onHome,
  onPost,
  onOpenMessages,
  onOpenProfile,
  onLogout,
}) {
  const displayName = displayNameFor({ name, email, role });
  const handlers = { home: onHome, post: onPost, messages: onOpenMessages, profile: onOpenProfile };
  const isOwner = role === 'owner';
  const { count: unreadCount } = useUnreadMessages();

  return (
    <header className={styles.topBar}>
      <div className={styles.brand}>
        <span className={styles.brandMark}><HomeIcon size={24} /></span>
        <span className={styles.brandText}>
          <span className={styles.brandName}>UEP Boarding House</span>
          <span className={styles.brandTagline}>Reservation</span>
        </span>
      </div>

      <nav className={styles.nav} aria-label="Main">
        {NAV_ITEMS[role].map(({ key, label, icon: NavIcon }) => {
          const isActive = key === active;
          return (
            <button
              key={key}
              type="button"
              className={`${styles.navLink} ${isActive ? styles.navLinkActive : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => handlers[key]?.()}
            >
              <NavIcon /> {label}
              {key === 'messages' && unreadCount > 0 && (
                <span className={styles.badge}>
                  <span aria-hidden="true">{badgeText(unreadCount)}</span>
                  <span className={styles.srOnly}> ({unreadCount} unread)</span>
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className={styles.account}>
        <button type="button" className={`${styles.logout} ${isOwner ? styles.logoutOwner : ''}`} onClick={onLogout}>
          LOG OUT
        </button>
        <AccountAvatar photo={photo} displayName={displayName} isOwner={isOwner} />
        <span className={styles.accountText}>
          <span className={styles.accountName}>{displayName}</span>
          <span className={styles.accountRole}>{subtitle}</span>
        </span>
      </div>
    </header>
  );
}
