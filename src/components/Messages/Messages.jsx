import { useEffect, useId, useMemo, useRef, useState } from 'react';
import styles from './Messages.module.css';
import { Avatar, Screen, cx, ui } from '../shared/ui';
import { BackIcon, BellIcon, SearchIcon, SendIcon } from '../BoarderHome/icons';
import { QUICK_REPLIES } from '../../data/messages';

// Below this width the list and the chat take turns (Messages.module.css).
const NARROW = '(max-width: 860px)';

function useNarrowScreen() {
  const query = () => window.matchMedia?.(NARROW);
  const [narrow, setNarrow] = useState(() => Boolean(query()?.matches));
  useEffect(() => {
    const media = query();
    if (!media?.addEventListener) return undefined;
    const update = () => setNarrow(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return narrow;
}

const PREVIEW_PREFIX = { me: 'You: ', bot: 'Auto-reply: ' };
const BUBBLE_CLASS = { me: styles.bubbleMe, bot: styles.bubbleBot };

export default function Messages({
  session,
  nav,
  threads,
  initialThreadId,
  loading = false,
  error = '',
  onSelectThread,
  onSend,
  // False for owners whose credentials aren't approved yet: they can read but not write.
  canSend = true,
  // Owners: how many review requests wait for an answer (from the server), and where to answer them.
  reviewRequestCount = 0,
  onViewReviewRequests,
}) {
  const isOwner = session?.role === 'owner';
  const searchId = useId();
  const [activeId, setActiveId] = useState(initialThreadId ?? threads[0]?.id);
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [sendError, setSendError] = useState('');
  const [sending, setSending] = useState(false);
  const [mobileThreadOpen, setMobileThreadOpen] = useState(Boolean(initialThreadId));
  const bubblesRef = useRef(null);

  // On a phone the chat is hidden behind the list until it is tapped.
  const narrow = useNarrowScreen();

  useEffect(() => {
    if (initialThreadId) setActiveId(initialThreadId);
  }, [initialThreadId]);

  const active = threads.find((t) => t.id === activeId) ?? threads[0];

  const visibleThreads = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter((t) =>
      [t.contact, t.context, t.detail, t.lastMessage?.text].join(' ').toLowerCase().includes(q));
  }, [threads, query]);

  // Keep the chat on screen selected when a new message moves another one to the top of the list.
  useEffect(() => {
    if (active?.id) setActiveId(active.id);
  }, [active?.id]);

  const shownId = !narrow || mobileThreadOpen ? active?.id : undefined;
  useEffect(() => {
    onSelectThread?.(shownId);
  }, [shownId, onSelectThread]);

  useEffect(() => {
    const el = bubblesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [active?.id, active?.messages.length]);

  const openThread = (id) => {
    setActiveId(id);
    setDraft('');
    setSendError('');
    setMobileThreadOpen(true);
  };

  // The server adds the auto-replies to a student's message. A message that wasn't saved goes back into
  // the box, so it isn't lost.
  const deliver = async (text, topic) => {
    if (!active || !canSend) return false;
    setSendError('');
    try {
      await onSend?.(active.id, text, topic);
      return true;
    } catch (failure) {
      setSendError(failure.message);
      return false;
    }
  };

  const send = async (e) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setDraft('');
    if (!await deliver(text)) setDraft((typed) => typed || text);
    setSending(false);
  };

  const sendQuickReply = ({ text, topic }) => deliver(text, topic);

  return (
    <Screen session={session} nav={nav} active="messages">
      <div>
        <h1 className={ui.pageTitle}>Messages</h1>
        <p className={styles.subtitle}>
          {isOwner
            ? 'Students asking about the boarding houses you own.'
            : 'Owners you have messaged about their boarding houses.'}
        </p>
      </div>

      {error && <p className={ui.fieldError} role="alert">{error}</p>}

      {isOwner && reviewRequestCount > 0 && (
        <div className={cx(ui.notice, styles.banner)} role="status">
          <BellIcon size={24} />
          <span className={styles.bannerText}>
            {reviewRequestCount === 1 ? 'A student wants' : `${reviewRequestCount} students want`} to review your boarding house.
          </span>
          {onViewReviewRequests && (
            <button type="button" className={cx(ui.btn, ui.btnSmall, ui.btnNavy)} onClick={onViewReviewRequests}>
              View requests
            </button>
          )}
        </div>
      )}

      <div className={cx(styles.inbox, mobileThreadOpen && styles.inboxThreadOpen)}>
        <aside className={styles.chatList} aria-label="Conversations">
          <label htmlFor={searchId} className={styles.search}>
            <SearchIcon size={20} />
            <span className={ui.visuallyHidden}>{isOwner ? 'Search students' : 'Search owners'}</span>
            <input
              id={searchId}
              type="search"
              className={styles.searchInput}
              placeholder={isOwner ? 'Search students' : 'Search owners'}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>

          <ul className={styles.chats}>
            {visibleThreads.map((t) => {
              const last = t.lastMessage;
              const isActive = t.id === active?.id;
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    className={cx(styles.chat, isActive && styles.chatActive)}
                    aria-current={isActive ? 'true' : undefined}
                    onClick={() => openThread(t.id)}
                  >
                    <Avatar name={t.contact} src={t.photo} size={48} />
                    <span className={styles.chatText}>
                      <span className={styles.chatTop}>
                        <span className={cx(styles.chatName, t.unread > 0 ? styles.chatNameUnread : styles.chatNameRead)}>{t.contact}</span>
                        <span className={cx(styles.chatTime, t.unread > 0 && styles.chatTimeUnread)}>
                          {t.unread > 0 && <span className={styles.unreadDot} aria-hidden="true" />}
                          {t.time}
                        </span>
                      </span>
                      {t.context && <span className={styles.chatContext}>{t.context}</span>}
                      <span className={cx(styles.chatPreview, t.unread > 0 && styles.chatPreviewUnread)}>
                        {last ? `${PREVIEW_PREFIX[last.from] ?? ''}${last.text}` : 'No messages yet'}
                      </span>
                    </span>
                    {t.unread > 0 && (
                      <span className={styles.unread} aria-label={`${t.unread} unread`}>{t.unread}</span>
                    )}
                  </button>
                </li>
              );
            })}
            {visibleThreads.length === 0 && query && <li className={styles.noResults}>No conversations match “{query}”.</li>}
          </ul>
        </aside>

        {active ? (
          <section className={styles.thread} aria-label={`Conversation with ${active.contact}`}>
            <header className={styles.threadHead}>
              <button
                type="button"
                className={cx(ui.backButton, styles.mobileBack)}
                onClick={() => setMobileThreadOpen(false)}
                aria-label="Back to conversations"
              >
                <BackIcon />
              </button>
              <Avatar name={active.contact} src={active.photo} size={48} />
              <div>
                <p className={styles.threadName}>{active.contact}</p>
                <p className={styles.threadDetail}>{active.detail}</p>
              </div>
            </header>

            <div ref={bubblesRef} className={styles.bubbles} aria-live="polite">
              {active.messages.length === 0 && (
                <p className={styles.emptyThread}>
                  {active.loaded ? `Say hi to ${active.contact} — ask about slots, rent or visiting.` : 'Loading messages…'}
                </p>
              )}
              {active.messages.map((m) => (
                <div key={m.id} className={cx(styles.bubbleRow, m.from === 'me' && styles.bubbleRowMe)}>
                  <p className={cx(styles.bubble, BUBBLE_CLASS[m.from] ?? styles.bubbleThem)}>
                    {m.from === 'bot' && (
                      <span className={styles.bubbleLabel}>Auto-reply · from the listing details</span>
                    )}
                    {m.text}
                    <span className={styles.bubbleTime}>{m.time}</span>
                  </p>
                </div>
              ))}
            </div>

            {!isOwner && (
              <div className={styles.quickReplies} role="group" aria-label="Quick replies">
                {QUICK_REPLIES.map((q) => (
                  <button key={q.id} type="button" className={styles.quickReply} onClick={() => sendQuickReply(q)}>
                    {q.text}
                  </button>
                ))}
              </div>
            )}

            {sendError && <p className={ui.fieldError} role="alert">{sendError}</p>}
            {!canSend && (
              <p className={ui.notice} role="status">You can send messages once the admin approves your credentials.</p>
            )}

            <form className={cx(styles.composer, !isOwner && styles.composerWithChips)} onSubmit={send}>
              <label className={styles.composerField}>
                <span className={ui.visuallyHidden}>Message</span>
                <input
                  type="text"
                  className={styles.composerInput}
                  placeholder={isOwner ? 'Type your reply…' : 'Type your message…'}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  maxLength={1000}
                  disabled={!canSend}
                />
              </label>
              <button type="submit" className={styles.sendButton} aria-label="Send message" disabled={!canSend || sending || !draft.trim()}>
                <SendIcon size={20} />
              </button>
            </form>
          </section>
        ) : (
          <section className={styles.thread}>
            <p className={styles.emptyThread}>{loading ? 'Loading conversations…' : 'No conversations yet.'}</p>
          </section>
        )}
      </div>
    </Screen>
  );
}
