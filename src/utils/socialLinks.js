/* Social links (Facebook, Instagram, Messenger): checking what someone typed, and showing saved links.
   The same rules as the server (server/utils/socialLinks.js): the form shows the same error the server
   would give, and only links on the platform's own site are accepted. */

export const SOCIAL_PLATFORMS = [
  { key: 'facebook', label: 'Facebook', hosts: ['facebook.com', 'fb.com', 'fb.me'], base: 'https://www.facebook.com/', example: 'facebook.com/your.name' },
  { key: 'instagram', label: 'Instagram', hosts: ['instagram.com', 'instagr.am'], base: 'https://www.instagram.com/', example: 'instagram.com/your.handle' },
  { key: 'messenger', label: 'Messenger', hosts: ['m.me', 'messenger.com'], base: 'https://m.me/', example: 'm.me/your.name' },
];
const BY_KEY = Object.fromEntries(SOCIAL_PLATFORMS.map((p) => [p.key, p]));
const MAX_LENGTH = 255;
const HANDLE = /^@?[A-Za-z0-9._-]{1,100}$/;

/* What someone typed → { url } (a full https:// link, or '' when empty) or { error }.
   "facebook.com/maria" → https://facebook.com/maria · "@maria" or "maria" → https://www.facebook.com/maria */
export function normalizeSocialLink(platform, raw) {
  const spec = BY_KEY[platform];
  const value = String(raw ?? '').trim();
  if (!value) return { url: '' };
  if (value.length > MAX_LENGTH) return { error: `Keep the ${spec.label} link under ${MAX_LENGTH} characters.` };

  if (HANDLE.test(value) && !value.includes('..') && !/\.(com|me|am)$/i.test(value)) {
    return { url: spec.base + value.replace(/^@/, '') };
  }

  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value.replace(/^\/+/, '')}`;
  let url;
  try {
    url = new URL(withScheme);
  } catch {
    return { error: `Enter a valid ${spec.label} link, like ${spec.example}` };
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    return { error: `Enter a ${spec.label} link that starts with https://` };
  }
  const fullHost = url.hostname.toLowerCase();
  const host = fullHost.replace(/^www\./, '');
  if (!spec.hosts.some((h) => fullHost === h || fullHost.endsWith(`.${h}`))) {
    return { error: `That link isn’t on ${spec.label}. Use ${spec.example}` };
  }
  if (url.pathname.replace(/\/+$/, '') === '' && !url.search) {
    return { error: `Add your ${spec.label} name after ${host}/` };
  }
  url.protocol = 'https:';
  url.hash = '';
  return { url: url.toString() };
}

/* A saved link → a safe href (https only), or null. Older profiles may hold "facebook.com/x" without
   https://, so those are normalized too; anything that isn't a link to the platform gives null. */
export function socialHref(platform, value) {
  const { url } = normalizeSocialLink(platform, value);
  return url || null;
}

// "https://www.facebook.com/maria.santos/" → "facebook.com/maria.santos"
export const socialDisplay = (url) => url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '');
