import styles from './LoadingScreen.module.css';

/* Full-screen "please wait" (e.g. while a saved log-in or a listing is loaded). With `title`, it is a
   message screen instead (no spinner), e.g. "Listing not found", with an optional `action` button. */
export default function LoadingScreen({ message = 'Loading…', title, action }) {
  if (title) {
    return (
      <main className={styles.screen}>
        <span className={styles.brand}>UEP Boarding House</span>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.message} role="alert">{message}</p>
        {action && <button type="button" className={styles.action} onClick={action.onClick}>{action.label}</button>}
      </main>
    );
  }
  return (
    <main className={styles.screen} aria-busy="true">
      <span className={styles.brand}>UEP Boarding House</span>
      <span className={styles.spinner} aria-hidden="true" />
      <p className={styles.message} role="status">{message}</p>
    </main>
  );
}
