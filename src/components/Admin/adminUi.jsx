import { CheckIcon, ClockIcon, CloseIcon, MinusIcon } from '../BoarderHome/icons';
import styles from './Admin.module.css';

export const formatDate = (value) => (value
  ? new Date(value).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' })
  : '—');

export const formatPeso = (n) => `₱${Number(n).toLocaleString('en-PH')}`;

/* Status shown with an icon and a word, never by color alone. */
const STATUS = {
  pending: { label: 'Waiting for review', icon: ClockIcon, tone: 'warning' },
  approved: { label: 'Approved', icon: CheckIcon, tone: 'good' },
  rejected: { label: 'Rejected', icon: CloseIcon, tone: 'critical' },
  none: { label: 'No credentials sent', icon: MinusIcon, tone: 'neutral' },
  public: { label: 'Public', icon: CheckIcon, tone: 'good' },
  archived: { label: 'Hidden', icon: MinusIcon, tone: 'neutral' },
  ownerUnapproved: { label: 'Not public: owner not approved', icon: ClockIcon, tone: 'warning' },
};

export function StatusChip({ status }) {
  const { label, icon: Icon, tone } = STATUS[status] ?? STATUS.none;
  return (
    <span className={`${styles.status} ${styles[`status_${tone}`]}`}>
      <Icon size={14} /> {label}
    </span>
  );
}

/* Loading, empty and error states for a section. */
export function SectionState({ kind, children, onRetry }) {
  if (kind === 'loading') {
    return (
      <div className={styles.state} role="status" aria-busy="true">
        <span className={styles.spinner} aria-hidden="true" /> {children}
      </div>
    );
  }
  if (kind === 'error') {
    return (
      <div className={`${styles.state} ${styles.stateError}`} role="alert">
        <p>{children}</p>
        {onRetry && <button type="button" className={`${styles.btn} ${styles.btnOutline}`} onClick={onRetry}>Try again</button>}
      </div>
    );
  }
  return <div className={styles.state}><p>{children}</p></div>;
}

/* A row of filter chips: options [{ value, label, count }]. */
export function FilterChips({ label, options, value, onChange }) {
  return (
    <div className={styles.filters} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value}
          className={`${styles.filter} ${value === o.value ? styles.filterActive : ''}`} onClick={() => onChange(o.value)}>
          {o.label}
          {o.count !== undefined && <span className={styles.filterCount}>{o.count}</span>}
        </button>
      ))}
    </div>
  );
}
