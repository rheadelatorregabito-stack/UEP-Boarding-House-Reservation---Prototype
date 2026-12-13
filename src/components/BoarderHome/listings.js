/* Labels, filter defaults and formatting for listings. The listings themselves come from the API
   (src/api/listings.js → GET /api/listings). */

export const PRICE_MIN = 500;
export const PRICE_MAX = 5000;
export const PRICE_STEP = 100;

export const ZONES = [1, 2, 3];

export const GENDER_LABELS = { boys: 'Boys only', girls: 'Girls only', mixed: 'Boys & Girls' };
export const ROOM_LABELS = { shared: 'Shared room', studio: 'Studio' };

export const SORT_OPTIONS = [
  { value: 'price-asc', label: 'Price low to high' },
  { value: 'price-desc', label: 'Price high to low' },
  { value: 'rating', label: 'Top rated' },
  { value: 'slots', label: 'Most slots left' },
];

export const DEFAULT_FILTERS = {
  gender: 'any',
  minPrice: PRICE_MIN,
  maxPrice: PRICE_MAX,
  roomType: 'any',
  zones: [],
};

/* Colours for the house illustration shown until a listing has photos. The sample listings keep the
   colours they had before listings moved to the database; others get one by id. */
const PALETTES = {
  sampaguita: { sky: '#cfe3ff', body: '#ffffff', roof: '#e5383b' },
  'sampaguita-annex': { sky: '#fff1c2', body: '#ffe08a', roof: '#1d4ed8' },
  'villa-marites': { sky: '#fff1c2', body: '#ffe08a', roof: '#1d4ed8' },
  'kuya-jun': { sky: '#d8f3e0', body: '#bfe8c9', roof: '#0b1b4d' },
  'casa-ligaya': { sky: '#ffd9db', body: '#ffffff', roof: '#ffc72c' },
  'bahay-ni-lola': { sky: '#e4daff', body: '#fff6d6', roof: '#16a34a' },
  'palm-studio': { sky: '#cff3f5', body: '#ffffff', roof: '#0b1b4d' },
};
export const PALETTE_LIST = Object.values(PALETTES);

export const paletteFor = ({ id, slug } = {}) =>
  PALETTES[slug] ?? PALETTE_LIST[Math.abs(Number(id) || 0) % PALETTE_LIST.length];

const pesoFormatter = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  maximumFractionDigits: 0,
});

export const formatPrice = (value) => pesoFormatter.format(value);

export const pluralize = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/* The feed's search box, filters and sort → GET /api/listings query parameters (server/routes/listings.js
   does the matching: every word must match; a number of 100 or more means "at most that price").
   Price limits are sent only when moved off the slider's ends, so listings above ₱5,000 aren't hidden. */
export function feedParams(filters, query = '', sort = 'price-asc') {
  return {
    q: query.trim(),
    sort,
    gender: filters.gender !== 'any' ? filters.gender : '',
    roomType: filters.roomType !== 'any' ? filters.roomType : '',
    minPrice: filters.minPrice !== PRICE_MIN ? filters.minPrice : '',
    maxPrice: filters.maxPrice !== PRICE_MAX ? filters.maxPrice : '',
    zones: filters.zones.join(','),
  };
}

export function countActiveFilters(filters) {
  return [
    filters.gender !== 'any',
    filters.minPrice !== PRICE_MIN || filters.maxPrice !== PRICE_MAX,
    filters.roomType !== 'any',
    filters.zones.length > 0,
  ].filter(Boolean).length;
}
