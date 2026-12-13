import { useId, useState } from 'react';
import styles from './EditProfile.module.css';
import { cx, ui } from '../shared/ui';
import { passwordError } from '../../utils/password';

const FIELDS = [
  { key: 'currentPassword', label: 'Current password', autoComplete: 'current-password' },
  { key: 'newPassword', label: 'New password', autoComplete: 'new-password' },
  { key: 'confirmPassword', label: 'Confirm new password', autoComplete: 'new-password' },
];
const EMPTY = { currentPassword: '', newPassword: '', confirmPassword: '' };

/* Its own form below the profile: onChangePassword({ currentPassword, newPassword }) saves it on the server
   and may reject with the server's message and the field it is about. */
export default function ChangePassword({ onChangePassword }) {
  const id = useId();
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const { currentPassword, newPassword, confirmPassword } = form;
    const next = {
      currentPassword: currentPassword ? '' : 'Enter your current password.',
      newPassword: passwordError(newPassword),
      confirmPassword: confirmPassword === newPassword ? '' : 'The two passwords don’t match.',
    };
    setErrors(next);
    setStatus('');
    if (Object.values(next).some(Boolean)) return;
    setBusy(true);
    try {
      await onChangePassword({ currentPassword, newPassword });
      setForm(EMPTY);
      setStatus('Password changed. Other devices were logged out.');
    } catch (error) {
      setErrors({ [error.field || 'form']: error.message });
    }
    setBusy(false);
  };

  return (
    <form className={styles.form} onSubmit={submit} aria-label="Change password" noValidate>
      <h2 className={styles.sectionTitle}>Change password</h2>
      {FIELDS.map(({ key, label, autoComplete }) => (
        <div key={key} className={ui.field}>
          <label htmlFor={`${id}-${key}`} className={ui.label}>{label}</label>
          <div className={cx(ui.inputWrap, errors[key] && styles.invalid)}>
            <input
              id={`${id}-${key}`}
              type="password"
              className={ui.input}
              value={form[key]}
              autoComplete={autoComplete}
              aria-invalid={Boolean(errors[key])}
              onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
            />
          </div>
          {errors[key] && <p className={ui.fieldError} role="alert">{errors[key]}</p>}
        </div>
      ))}
      {errors.form && <p className={ui.fieldError} role="alert">{errors.form}</p>}
      {status && <p className={ui.notice} role="status">{status}</p>}
      <div className={styles.actions}>
        <button type="submit" className={cx(ui.btn, ui.btnNavy)} disabled={busy}>
          {busy ? 'Changing…' : 'Change password'}
        </button>
      </div>
    </form>
  );
}
