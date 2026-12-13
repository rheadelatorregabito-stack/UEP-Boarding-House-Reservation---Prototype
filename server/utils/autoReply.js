/* The BoardEase auto-reply helper: answers a student's common questions from the listing's own data.
   The server writes these messages (sender_role 'bot'), so a student can't send their own text as an
   "auto-reply". The app's test fake (src/api/__mocks__/messages.js) uses this same file. */

const GENDER_LABELS = { boys: 'Boys only', girls: 'Girls only', mixed: 'Boys & Girls' };
const ROOM_LABELS = { shared: 'Shared room', studio: 'Studio' };
const formatPrice = (n) => `₱${n.toLocaleString('en-PH')}`;

// Quick-reply buttons send one of these as `topic`; typed messages are matched by keyword.
const TOPIC_KEYWORDS = [
  ['slots', /\b(slots?|vacant|vacancy|available|availability|bakante)\b/i],
  ['price', /\b(rent|price|how much|magkano|cost|monthly)\b|₱/i],
  ['payment', /\b(payments?|pay|deposit|advance|due dates?|downpayment)\b/i],
  ['visit', /\b(visit|schedule|tour|see the (room|place|unit|house))\b/i],
  ['amenities', /\b(wi-?fi|internet|amenities|cr|bathroom|kitchen|cook|cooking|water|aircon|laundry)\b/i],
];
const TOPICS = TOPIC_KEYWORDS.map(([topic]) => topic);

/* Every topic a typed message asks about. The payment answer already states the rent, so it replaces the price one. */
function topicsFor(text = '') {
  const topics = TOPIC_KEYWORDS.filter(([, pattern]) => pattern.test(text)).map(([topic]) => topic);
  return topics.includes('payment') ? topics.filter((t) => t !== 'price') : topics;
}

/* listing: { name, owner, price, gender, roomType, slotsLeft, totalSlots, zone, area, distance, amenities } */
function helperReplyFor(topic, listing) {
  if (!topic || !listing) return null;
  const room = [ROOM_LABELS[listing.roomType], GENDER_LABELS[listing.gender]].filter(Boolean).join(', ').toLowerCase();
  const rent = `${formatPrice(listing.price)} per month`;

  switch (topic) {
    case 'slots':
      if (listing.slotsLeft <= 0) {
        return `${listing.name} is fully booked right now (0 of ${listing.totalSlots ?? '?'} slots). `
          + `${listing.owner} can tell you when a slot opens.`;
      }
      return `${listing.name} has ${listing.slotsLeft} slot${listing.slotsLeft === 1 ? '' : 's'} left`
        + `${listing.totalSlots ? ` out of ${listing.totalSlots}` : ''} (${room}). `
        + 'You can reserve one from the post page.';
    case 'price': {
      const perks = listing.amenities?.length ? ` Includes: ${listing.amenities.slice(0, 4).join(', ')}.` : '';
      return `Rent at ${listing.name} is ${rent} for a ${room}.${perks}`;
    }
    case 'payment':
      return `Listed rent is ${rent}. Deposit, advance and due dates are set by ${listing.owner}, `
        + 'who will confirm them in this chat.';
    case 'visit':
      return `${listing.name} is in Zone ${listing.zone}, ${listing.area}${listing.distance ? ` (${listing.distance})` : ''}. `
        + `${listing.owner} will reply here to confirm a day and time for your visit.`;
    case 'amenities':
      return listing.amenities?.length
        ? `${listing.name} offers: ${listing.amenities.join(', ')}. Ask ${listing.owner} here about anything not listed.`
        : `${listing.owner} will reply here with the amenities at ${listing.name}.`;
    default:
      return null;
  }
}

/* The replies to a student's message: the quick reply's topic, or whatever the typed text asks about. */
function autoRepliesFor({ text, topic }, listing) {
  const topics = TOPICS.includes(topic) ? [topic] : topicsFor(text);
  return topics.map((t) => helperReplyFor(t, listing)).filter(Boolean);
}

module.exports = { autoRepliesFor, topicsFor, helperReplyFor };
