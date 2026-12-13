import { useCallback, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import * as adminApi from '../../api/admin';
import LoadingScreen from '../shared/LoadingScreen';
import { BackIcon, HomeIcon, LockIcon, MailIcon, ShieldIcon, StarIcon } from '../BoarderHome/icons';
import CredentialReview from './CredentialReview';
import ListingsModeration from './ListingsModeration';
import SystemStats from './SystemStats';
import bar from '../BoarderTopBar/BoarderTopBar.module.css';
import styles from './Admin.module.css';

/* The admin area at /admin, separate from the student and owner screens (no app navigation bar).
   Sign in with an admin account (admins table); the session token is kept in localStorage and checked
   with GET /api/admin/me after a refresh. Tabs: /admin/credentials, /admin/listings, /admin/stats. */
export default function AdminApp() {
  const [admin, setAdmin] = useState(null);
  const [checking, setChecking] = useState(true);
  const [notice, setNotice] = useState('');
  const [pendingCount, setPendingCount] = useState(null);

  useEffect(() => {
    let live = true;
    adminApi.restoreAdminSession()
      .then((found) => { if (live) setAdmin(found); })
      .catch((error) => { if (live) setNotice(error.message); })
      .finally(() => { if (live) setChecking(false); });
    return () => { live = false; };
  }, []);

  // Any admin call answered 401 (session expired or logged out elsewhere) returns to the sign-in screen.
  const onApiError = useCallback((error) => {
    if (error?.status === 401) {
      setAdmin(null);
      setNotice('Your admin session has ended. Please sign in again.');
      return true;
    }
    return false;
  }, []);

  const logout = async () => {
    await adminApi.adminLogout();
    setAdmin(null);
    setPendingCount(null);
    setNotice('You signed out of the admin area.');
  };

  if (checking) return <LoadingScreen message="Checking your admin session…" />;
  if (!admin) {
    return <AdminLogin notice={notice} onSignedIn={(a) => { setNotice(''); setAdmin(a); }} />;
  }

  const tabs = [
    { to: '/admin/credentials', label: 'Owner credentials', icon: ShieldIcon, badge: pendingCount },
    { to: '/admin/listings', label: 'Listings', icon: HomeIcon },
    { to: '/admin/stats', label: 'System stats', icon: StarIcon },
  ];

  return (
    <div className={styles.screen}>
      {/* The student and owner top bar (same stylesheet), with the admin sections as its tabs. */}
      <header className={bar.topBar}>
        <div className={bar.brand}>
          <span className={bar.brandMark} aria-hidden="true"><HomeIcon size={24} /></span>
          <span className={bar.brandText}>
            <span className={bar.brandName}>UEP Boarding House</span>
            <span className={bar.brandTagline}>Reservation<span className={styles.taglineRole}> · Admin</span></span>
          </span>
          <span className={`${styles.roleBadge} ${styles.barBadge}`}><ShieldIcon size={13} /> Admin</span>
        </div>

        <nav className={`${bar.nav} ${styles.nav}`} aria-label="Admin sections">
          {tabs.map(({ to, label, icon: Icon, badge }) => (
            <NavLink key={to} to={to}
              className={({ isActive }) => `${bar.navLink} ${styles.navLink} ${isActive ? bar.navLinkActive : ''}`}>
              <Icon size={20} /> {label}
              {badge > 0 && <span className={bar.badge} aria-label={`${badge} waiting`}>{badge > 9 ? '9+' : badge}</span>}
            </NavLink>
          ))}
        </nav>

        <div className={bar.account}>
          <button type="button" className={bar.logout} onClick={logout}>LOG OUT</button>
          <span className={`${bar.avatar} ${styles.barAvatar}`} aria-hidden="true">{admin.fullName.charAt(0).toUpperCase()}</span>
          <span className={bar.accountText}>
            <span className={bar.accountName}>{admin.fullName}</span>
            <span className={bar.accountRole}>{admin.email}</span>
          </span>
        </div>
      </header>

      <main className={styles.content}>
        <Routes>
          {/* Absolute paths: inside /admin/* a relative link resolves against the current address, so
              "listings" from /admin/stats would become /admin/stats/listings (and the catch-all would loop). */}
          <Route index element={<Navigate to="/admin/credentials" replace />} />
          <Route path="credentials" element={<CredentialReview onApiError={onApiError} onPendingCount={setPendingCount} />} />
          <Route path="listings" element={<ListingsModeration onApiError={onApiError} />} />
          <Route path="stats" element={<SystemStats onApiError={onApiError} />} />
          <Route path="*" element={<Navigate to="/admin/credentials" replace />} />
        </Routes>
      </main>
    </div>
  );
}

function AdminLogin({ notice, onSignedIn }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState({ message: '', field: '' });
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!email.trim()) { setError({ message: 'Enter your admin email.', field: 'email' }); return; }
    if (!password) { setError({ message: 'Enter your password.', field: 'password' }); return; }
    setBusy(true);
    setError({ message: '', field: '' });
    try {
      onSignedIn(await adminApi.adminLogin({ email: email.trim(), password }));
    } catch (err) {
      setError({ message: err.message, field: err.field || '' });
      setBusy(false);
    }
  };

  return (
    <main className={`${styles.screen} ${styles.loginScreen}`}>
      <form className={styles.loginCard} onSubmit={submit} noValidate>
        <div className={styles.loginBrand}>
          <span className={styles.loginMark} aria-hidden="true"><HomeIcon size={26} /></span>
          <span className={styles.loginBrandText}>
            <span className={styles.loginBrandName}>UEP Boarding House</span>
            <span className={styles.loginBrandTag}>Reservation</span>
          </span>
          <span className={styles.roleBadge}><ShieldIcon size={13} /> Admin</span>
        </div>
        <div>
          <h1 className={styles.loginTitle}>Admin sign in</h1>
          <p className={styles.loginText}>For Boardease staff only. Review owner credentials, moderate listings and see system stats.</p>
        </div>

        {notice && <p className={styles.noticeInfo} role="status">{notice}</p>}

        <label className={styles.field}>
          <span className={styles.label}>Email</span>
          <span className={`${styles.inputWrap} ${error.field === 'email' ? styles.inputError : ''}`}>
            <MailIcon size={18} />
            <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@boardease.local" aria-invalid={error.field === 'email'} />
          </span>
        </label>

        <label className={styles.field}>
          <span className={styles.label}>Password</span>
          <span className={`${styles.inputWrap} ${error.field === 'password' ? styles.inputError : ''}`}>
            <LockIcon size={18} />
            <input type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password}
              onChange={(e) => setPassword(e.target.value)} aria-invalid={error.field === 'password'} />
            <button type="button" className={styles.linkButton} onClick={() => setShowPassword((s) => !s)}
              aria-pressed={showPassword}>
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </span>
        </label>

        {error.message && <p className={styles.error} role="alert">{error.message}</p>}

        <button type="submit" className={`${styles.btn} ${styles.btnPrimary} ${styles.btnBlock}`} disabled={busy} aria-busy={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <a href="/" className={styles.linkButton}>
          <BackIcon size={16} /> Go to the Boardease site
        </a>
      </form>
    </main>
  );
}
