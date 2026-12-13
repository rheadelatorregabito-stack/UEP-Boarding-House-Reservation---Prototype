import { SOCIAL_PLATFORMS, socialDisplay, socialHref } from '../../utils/socialLinks';
import { LinkIcon } from '../BoarderHome/icons';
import styles from './SocialLinks.module.css';

/* Someone's social links as real links that open in a new tab. Only links on the platform's own site are
   shown (socialHref), so a saved value can never point anywhere else. `links` = { facebook, instagram,
   messenger }; `name` is whose links they are, for screen readers ("Lourdes Cabal on Facebook").
   Renders nothing when there are no links (or `empty` if given). */
export default function SocialLinks({ links = {}, name, empty = null, compact = false }) {
  const items = SOCIAL_PLATFORMS
    .map((p) => ({ ...p, href: socialHref(p.key, links[p.key]) }))
    .filter((p) => p.href);
  if (!items.length) return empty;

  return (
    <ul className={`${styles.list} ${compact ? styles.compact : ''}`} aria-label={name ? `${name}'s social links` : 'Social links'}>
      {items.map(({ key, label, href }) => (
        <li key={key}>
          <a
            className={styles.link}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${name ? `${name} on ` : ''}${label} (opens in a new tab)`}
          >
            <LinkIcon size={16} />
            <span className={styles.platform}>{label}</span>
            {!compact && <span className={styles.url}>{socialDisplay(href)}</span>}
          </a>
        </li>
      ))}
    </ul>
  );
}
