import { useCallback, useEffect, useRef, useState } from 'react';
import Messages from './Messages';
import * as messagesApi from '../../api/messages';
import { useUnreadMessages } from '../../notifications/UnreadMessages';

export const POLL_MS = 3000;

/* '9:41 AM' today, 'Yesterday', 'Mon' within a week, otherwise 'Dec 2'. */
export function timeLabel(date, now = new Date()) {
  const then = new Date(date);
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(then).setHours(0, 0, 0, 0)) / 86400000);
  if (days <= 0) return then.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' });
  if (days === 1) return 'Yesterday';
  return then.toLocaleDateString('en-US', days < 7 ? { weekday: 'short' } : { month: 'short', day: 'numeric' });
}

// New messages join the old ones once each, in the order the server saved them.
const merge = (old = [], added = []) => {
  const byId = new Map([...old, ...added].map((m) => [m.id, m]));
  return [...byId.values()].sort((a, b) => a.id - b.id);
};

/* The Messages screen for the logged-in student or owner: loads the inbox and the open chat from the API
   and asks again every few seconds (while the tab is visible), so replies appear without a refresh. */
export default function MessagesPage({ session, nav, initialThreadId, loadError = '', ...props }) {
  const myRole = session.role;
  const [conversations, setConversations] = useState(null);
  const [chats, setChats] = useState({}); // conversation id → messages
  const [activeId, setActiveId] = useState(initialThreadId);
  const [error, setError] = useState('');
  // The newest message id *fetched* per chat. Sent messages don't move it, so a reply saved just before
  // one of ours is still picked up by the next poll.
  const cursors = useRef({});
  const { refresh: refreshBadge } = useUnreadMessages();

  const refresh = useCallback(async () => {
    try {
      // The open chat first: fetching it marks it read, so the counts asked for next are already right.
      if (activeId) {
        const added = await messagesApi.getMessages(activeId, cursors.current[activeId] ?? 0);
        if (added.length) cursors.current[activeId] = added[added.length - 1].id;
        setChats((all) => ({ ...all, [activeId]: merge(all[activeId], added) }));
      }
      setConversations(await messagesApi.getConversations());
      refreshBadge();
      setError('');
    } catch (failure) {
      setError(failure.message);
    }
  }, [activeId, refreshBadge]);

  useEffect(() => {
    let timer;
    let stopped = false;
    // One request at a time: the next is scheduled when this one is answered.
    const poll = async () => {
      if (document.visibilityState !== 'hidden') await refresh();
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    };
    poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [refresh]);

  const send = async (conversationId, text, topic) => {
    const saved = await messagesApi.sendMessage(conversationId, text, topic);
    setChats((all) => ({ ...all, [conversationId]: merge(all[conversationId], saved) }));
    refresh();
  };

  const toBubble = (m) => ({
    id: m.id,
    from: m.senderRole === myRole ? 'me' : m.senderRole === 'bot' ? 'bot' : 'them',
    text: m.body,
    time: timeLabel(m.createdAt),
  });

  const threads = (conversations ?? []).map((c) => ({
    id: c.id,
    contact: c.with.name,
    photo: c.with.avatarUrl,
    context: myRole === 'boarder' ? c.listing?.name : undefined,
    detail: `${myRole === 'boarder' ? 'Owner ·' : 'Student · Re:'} ${c.listing?.name ?? 'Removed listing'}`,
    time: c.lastMessage ? timeLabel(c.lastMessage.createdAt) : '',
    unread: c.unread_count,
    lastMessage: c.lastMessage && toBubble(c.lastMessage),
    loaded: Boolean(chats[c.id]),
    messages: (chats[c.id] ?? []).map(toBubble),
  }));

  return (
    <Messages
      session={session}
      nav={nav}
      threads={threads}
      loading={conversations === null}
      error={error || loadError}
      initialThreadId={initialThreadId}
      onSelectThread={setActiveId}
      onSend={send}
      canSend={myRole !== 'owner' || Boolean(session.approved)}
      {...props}
    />
  );
}
