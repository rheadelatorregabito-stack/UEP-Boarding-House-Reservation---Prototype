import { normalizeSocialLink, socialDisplay, socialHref } from './socialLinks';

test.each([
  ['facebook', 'facebook.com/maria.santos', 'https://facebook.com/maria.santos'],
  ['facebook', 'www.facebook.com/maria.santos', 'https://www.facebook.com/maria.santos'],
  ['facebook', 'http://m.facebook.com/maria', 'https://m.facebook.com/maria'],
  ['facebook', 'maria.santos', 'https://www.facebook.com/maria.santos'],
  ['instagram', '@ana_r', 'https://www.instagram.com/ana_r'],
  ['messenger', 'm.me/ana', 'https://m.me/ana'],
  ['messenger', 'https://www.messenger.com/t/ana#x', 'https://www.messenger.com/t/ana'],
  ['facebook', '   ', ''],
])('%s "%s" is saved as %s', (platform, input, url) => {
  expect(normalizeSocialLink(platform, input)).toEqual({ url });
});

test.each([
  ['facebook', 'javascript:alert(1)'],
  ['facebook', 'data:text/html,hi'],
  ['facebook', 'https://facebook.com.evil.example/x'],
  ['facebook', 'https://evilfacebook.com/x'],
  ['facebook', 'instagram.com/ana'],
  ['facebook', 'facebook.com'],
  ['instagram', 'https://user:pass@instagram.com/x'],
  ['messenger', 'not a link at all'],
])('%s "%s" is refused', (platform, input) => {
  expect(normalizeSocialLink(platform, input).error).toEqual(expect.any(String));
  expect(socialHref(platform, input)).toBeNull();
});

test('older saved values without https:// still become safe links', () => {
  expect(socialHref('facebook', 'facebook.com/lourdes.cabal')).toBe('https://facebook.com/lourdes.cabal');
  expect(socialDisplay('https://www.facebook.com/lourdes.cabal/')).toBe('facebook.com/lourdes.cabal');
});
