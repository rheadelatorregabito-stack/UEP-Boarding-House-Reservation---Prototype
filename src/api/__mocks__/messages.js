/* In-memory stand-in for the messages API (jest.mock('./api/messages')), with the server's rules
   (server/routes/messages.js): one conversation per student and listing, only members see it, only approved
   owners send, and auto-replies come from the same helper the server uses. */

import { getSession } from '../client';
import { __boarderForToken } from '../boarders';
import { __ownerApproved, __ownerIdForToken, __ownerName } from '../owners';
import { __listingDetails } from '../listings';

const { autoRepliesFor } = require('../../../server/utils/autoReply');

let conversations = [];
let messages = [];
let seeded = new Set();
let nextId = 1;

export function __resetFakeMessages() {
  conversations = [];
  messages = [];
  seeded = new Set();
  nextId = 1;
}

const fail = (status, message) => Promise.reject(Object.assign(new Error(message), { status }));
const me = () => {
  const token = getSession()?.token;
  const student = __boarderForToken(token);
  if (student) return { role: 'boarder', id: student.id, name: student.name };
  const ownerId = __ownerIdForToken(token);
  return ownerId ? { role: 'owner', id: ownerId, name: __ownerName(ownerId) } : null;
};

const add = (conversation, senderRole, body, read = false) => {
  const message = {
    id: nextId++, conversationId: conversation.id, senderRole, body, createdAt: new Date().toISOString(), isRead: read,
  };
  messages.push(message);
  return message;
};

const create = (student, listingId) => {
  let found = conversations.find((c) => c.boarderId === student.id && c.listingId === listingId);
  if (!found) {
    const listing = __listingDetails(listingId);
    found = {
      id: nextId++, boarderId: student.id, boarderName: student.name, ownerId: listing.ownerId,
      ownerName: listing.owner, listingId, listingName: listing.name,
    };
    conversations.push(found);
  }
  return found;
};

/* Every student starts with two chats, like the demo student in database/seed.sql. */
const seed = (student) => {
  if (seeded.has(student.id)) return;
  seeded.add(student.id);
  const marites = create(student, 3);
  add(marites, 'boarder', 'Good day po! Is the studio still available?', true);
  add(marites, 'owner', 'Yes, the studio is still available.', true);
  const sampaguita = create(student, 1);
  add(sampaguita, 'boarder', 'Hi po! Is there still a slot for next semester?', true);
  add(sampaguita, 'owner', `Hello ${student.name}! Yes, we still have 3 slots.`);
};

const INCOMING = { boarder: ['owner'], owner: ['boarder', 'bot'] };
const thread = (c) => messages.filter((m) => m.conversationId === c.id);
const unreadIn = (c, role) => thread(c).filter((m) => !m.isRead && INCOMING[role].includes(m.senderRole));
const asApi = (c, role) => ({
  id: c.id,
  listing: { id: c.listingId, name: c.listingName },
  with: role === 'boarder'
    ? { role: 'owner', id: c.ownerId, name: c.ownerName, avatarUrl: null }
    : { role: 'boarder', id: c.boarderId, name: c.boarderName, avatarUrl: null },
  lastMessage: thread(c).at(-1) ?? null,
  unread_count: unreadIn(c, role).length,
  createdAt: new Date().toISOString(),
});

const own = (user, id) => conversations.find((c) => c.id === id && c[`${user.role}Id`] === user.id);

export async function getConversations() {
  const user = me();
  if (!user) return fail(401, 'Please log in again.');
  if (user.role === 'boarder') seed(user);
  return conversations
    .filter((c) => c[`${user.role}Id`] === user.id && (user.role === 'boarder' || thread(c).length))
    .sort((a, b) => (thread(b).at(-1)?.id ?? b.id) - (thread(a).at(-1)?.id ?? a.id))
    .map((c) => asApi(c, user.role));
}

export async function openConversation(listingId) {
  const user = me();
  if (user?.role !== 'boarder') return fail(401, 'Please log in again.');
  seed(user);
  if (!__listingDetails(listingId)) return fail(404, 'This listing isn’t available.');
  return asApi(create(user, Number(listingId)), 'boarder');
}

export async function getMessages(conversationId, after = 0) {
  const user = me();
  const conversation = user && own(user, conversationId);
  if (!conversation) return fail(404, 'Conversation not found.');
  unreadIn(conversation, user.role).forEach((m) => { m.isRead = true; });
  return thread(conversation).filter((m) => m.id > after).map((m) => ({ ...m }));
}

export async function sendMessage(conversationId, body, topic) {
  const user = me();
  const conversation = user && own(user, conversationId);
  if (!conversation) return fail(404, 'Conversation not found.');
  if (user.role === 'owner' && !__ownerApproved(user.id)) {
    return fail(403, 'Your credentials must be approved by the admin before you can send messages.');
  }
  const sent = [add(conversation, user.role, body)];
  if (user.role === 'boarder') {
    autoRepliesFor({ text: body, topic }, __listingDetails(conversation.listingId))
      .forEach((reply) => sent.push(add(conversation, 'bot', reply)));
  }
  return sent.map((m) => ({ ...m }));
}

export async function getUnreadCount() {
  const user = me();
  if (!user) return fail(401, 'Please log in again.');
  if (user.role === 'boarder') seed(user);
  return conversations
    .filter((c) => c[`${user.role}Id`] === user.id)
    .reduce((sum, c) => sum + unreadIn(c, user.role).length, 0);
}

/* Test helper: a message arriving from the other side while the screen is open. */
export const __receive = (ownerName, body) => {
  add(conversations.find((c) => c.ownerName === ownerName), 'owner', body);
};
