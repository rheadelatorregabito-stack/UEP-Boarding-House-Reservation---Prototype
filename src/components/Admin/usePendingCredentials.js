import { useCallback, useEffect, useRef, useState } from 'react';
import * as adminApi from '../../api/admin';

export const PENDING_POLL_MS = 4000;

/* The number of owners waiting for review, kept live while the admin is signed in (`active`): asks on
   sign-in, every 4 seconds, and when the window gets focus or comes back into view.
   - count: the number, or null before the first answer;
   - arrivals: goes up by one each time the number grows (new submissions);
   - setKnown(n): the screen learned the number itself (it loaded the owner list);
   - decided(): one waiting owner was just approved or rejected. */
export default function usePendingCredentials(active, onApiError) {
  const [count, setCount] = useState(null);
  const [arrivals, setArrivals] = useState(0);
  const known = useRef(null); // null until the first answer, which is never announced
  const asked = useRef(0); // an answer older than the last thing we learned is ignored

  const setKnown = useCallback((next) => {
    asked.current += 1;
    known.current = next;
    setCount(next);
  }, []);

  const refresh = useCallback(async () => {
    asked.current += 1;
    const request = asked.current;
    try {
      const next = await adminApi.getPendingCount();
      if (request !== asked.current) return;
      if (known.current !== null && next > known.current) setArrivals((n) => n + 1);
      known.current = next;
      setCount(next);
    } catch (error) {
      // A 401 shows the sign-in screen. Offline: keep the last number; the next poll tries again.
      if (request === asked.current) onApiError(error);
    }
  }, [onApiError]);

  const decided = useCallback(() => {
    if (known.current > 0) setKnown(known.current - 1);
    refresh();
  }, [refresh, setKnown]);

  useEffect(() => {
    if (!active) return undefined;
    const whenVisible = () => { if (document.visibilityState !== 'hidden') refresh(); };
    refresh();
    const timer = setInterval(whenVisible, PENDING_POLL_MS);
    window.addEventListener('focus', whenVisible);
    document.addEventListener('visibilitychange', whenVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', whenVisible);
      document.removeEventListener('visibilitychange', whenVisible);
      asked.current += 1; // drop any answer still on the way
      known.current = null;
      setCount(null);
      setArrivals(0);
    };
  }, [active, refresh]);

  return { count, arrivals, setKnown, decided };
}
