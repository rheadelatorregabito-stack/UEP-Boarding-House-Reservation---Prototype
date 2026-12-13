/* Social links on owner and student profiles: Facebook, Instagram, Messenger. The same rules as the app
   (src/utils/socialLinks.js), so a link the form accepts is the link that is saved.

   Accepted input, for example for Facebook:  facebook.com/maria.santos · www.facebook.com/maria.santos ·
   https://facebook.com/maria.santos · maria.santos · @maria.santos
   Saved as a full https:// URL on that platform's own site. Anything else (another site, javascript:, …)
   is refused, so a profile can't link people somewhere unexpected. */

const PLATFORMS = {
  facebook: { label: 'Facebook', hosts: ['facebook.com', 'fb.com', 'fb.me'], base: 'https://www.facebook.com/' },
  instagram: { label: 'Instagram', hosts: ['instagram.com', 'instagr.am'], base: 'https://www.instagram.com/' },
  messenger: { label: 'Messenger', hosts: ['m.me', 'messenger.com'], base: 'https://m.me/' },
};
const MAX_LENGTH = 255;
const HANDLE = /^@?[A-Za-z0-9._-]{1,100}$/;

/* → { url } (url is '' for an empty field) or { error } */
function normalizeSocialLink(platform, raw) {
  const spec = PLATFORMS[platform];
  const value = String(raw ?? '').trim();
  if (!value) return { url: '' };
  if (value.length > MAX_LENGTH) return { error: `Keep the ${spec.label} link under ${MAX_LENGTH} characters.` };

  // A bare handle ("maria.santos" or "@maria.santos") becomes a link on the platform.
  if (HANDLE.test(value) && !value.includes('..') && !/\.(com|me|am)$/i.test(value)) {
    return { url: spec.base + value.replace(/^@/, '') };
  }

  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value.replace(/^\/+/, '')}`;
  let url;
  try {
    url = new URL(withScheme);
  } catch {
    return { error: `Enter a valid ${spec.label} link, like ${spec.base.replace('https://', '')}your.name` };
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    return { error: `Enter a ${spec.label} link that starts with https://` };
  }
  const fullHost = url.hostname.toLowerCase();
  const onHost = (h) => fullHost === h || fullHost.endsWith(`.${h}`); // also www., m., web. …
  const host = fullHost.replace(/^www\./, '');
  if (!spec.hosts.some(onHost)) {
    return { error: `That link isn’t on ${spec.label}. Use ${spec.base.replace('https://', '')}your.name` };
  }
  if (url.pathname.replace(/\/+$/, '') === '' && !url.search) {
    return { error: `Add your ${spec.label} name after ${host}/` };
  }
  url.protocol = 'https:';
  url.hash = '';
  return { url: url.toString() };
}

module.exports = { PLATFORMS, normalizeSocialLink };
