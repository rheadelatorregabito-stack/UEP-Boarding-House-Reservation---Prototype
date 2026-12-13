/* Message calls to the Boardease API (server/routes/messages.js). Every call sends the logged-in account's
   token (auth: true). */

import { API_URL, request } from './client';

const withPhoto = (conversation) => ({
  ...conversation,
  with: {
    ...conversation.with,
    avatarUrl: conversation.with.avatarUrl ? `${API_URL}${conversation.with.avatarUrl}` : null,
  },
});

export const getConversations = async () =>
  (await request('/conversations', { auth: true })).conversations.map(withPhoto);

// Student: the chat about a listing, created if there isn't one yet.
export const openConversation = async (listingId) => withPhoto(
  (await request('/conversations', { method: 'POST', auth: true, json: { listingId } })).conversation);

// Also marks what the other side sent as read, so only ask for a chat that is on screen.
export const getMessages = async (conversationId, after = 0) =>
  (await request(`/conversations/${conversationId}/messages?after=${after}`, { auth: true })).messages;

// Returns what was saved: the message, then any auto-replies. `topic` comes with a quick reply.
export const sendMessage = async (conversationId, body, topic) => (await request(
  `/conversations/${conversationId}/messages`, { method: 'POST', auth: true, json: { body, topic } })).messages;

// Unread incoming messages over all conversations (the number on the Messages tab).
export const getUnreadCount = async () => (await request('/messages/unread-count', { auth: true })).unreadCount;
