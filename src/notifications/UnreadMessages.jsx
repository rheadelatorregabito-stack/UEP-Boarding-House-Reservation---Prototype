import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import styles from './UnreadMessages.module.css';
import * as messagesApi from '../api/messages';

export const UNREAD_POLL_MS = 4000;
const TOAST_MS = 6000;

// count: unread incoming messages of the logged-in account; refresh(): ask the server again now.
const UnreadContext = createContext({ count: 0, refresh: () => {} });
export const useUnreadMessages = () => useContext(UnreadContext);

export const badgeText = (count) => (count > 9 ? '9+' : String(count));

/* Keeps the Messages badge up to date while someone is logged in (`token`): asks on log-in and page load,
   every 4 seconds, and when the tab comes back into view. When the count goes up it shows a small notice,
   except on the Messages screen (`quiet`), where the new message is already on show. */
export default function UnreadMessagesProvider({ token, quiet = false, onOpen, children }) {
  const [count, setCount] = useState(0);
  const [toast, setToast] = useState(0); // the unread count to announce; 0 = no notice
  const previous = useRef(null); // null until the first answer, which is never announced
  const asked = useRef(0); // only the answer to the newest request counts
  const session = useRef(token);
  session.current = token;

  const refresh = useCallback(async () => {
    if (!session.current) return;
    asked.current += 1;
    const request = asked.current;
    const forToken = session.current;
    try {
      const next = await messagesApi.getUnreadCount();
      if (request !== asked.current || forToken !== session.current) return;
      if (previous.current !== null && next > previous.current) setToast(next);
      if (next === 0) setToast(0);
      previous.current = next;
      setCount(next);
    } catch {
      // Offline or logged out: keep the last number; the next poll tries again.
    }
  }, []);

  useEffect(() => {
    previous.current = null;
    setCount(0);
    setToast(0);
    if (!token) return undefined;
    const whenVisible = () => { if (document.visibilityState !== 'hidden') refresh(); };
    refresh();
    const timer = setInterval(whenVisible, UNREAD_POLL_MS);
    window.addEventListener('focus', whenVisible);
    document.addEventListener('visibilitychange', whenVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', whenVisible);
      document.removeEventListener('visibilitychange', whenVisible);
    };
  }, [token, refresh]);

  useEffect(() => {
    if (quiet) setToast(0);
  }, [quiet, toast]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(0), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <UnreadContext.Provider value={{ count, refresh }}>
      {children}
      {/* The live region stays in the page, so screen readers announce what appears in it. */}
      <div className={styles.region} role="status">
        {token && toast > 0 && !quiet && (
          <div className={styles.toast}>
            <span>{toast === 1 ? 'You have a new message' : `You have ${toast} unread messages`}</span>
            <button type="button" className={styles.open} onClick={() => { setToast(0); onOpen?.(); }}>Open</button>
            <button type="button" className={styles.close} onClick={() => setToast(0)} aria-label="Dismiss notification">×</button>
          </div>
        )}
      </div>
    </UnreadContext.Provider>
  );
}
