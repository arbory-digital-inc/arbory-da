// npm run test:preflight
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkHeadingOrder, checkLinkText, checkPlaceholders,
  checkBlogMetadata, checkBlockCode, MAX_LISTED,
  checkImageAlt, checkFragmentLinks, withFixList,
} from '../../scripts/preflight/rules.js';

test('heading-order: NA under two headings, YES stepping down and back up', () => {
  assert.equal(checkHeadingOrder([{ level: 1, text: 'A' }]).alignment, 'NA');
  const r = checkHeadingOrder([1, 2, 3, 2, 3, 4, 2].map((level) => ({ level, text: `h${level}` })));
  assert.equal(r.alignment, 'YES');
});

test('heading-order: lists every skip with both headings', () => {
  const r = checkHeadingOrder([
    { level: 1, text: 'Title' }, { level: 3, text: 'Too deep' }, { level: 2, text: 'Ok' }, { level: 5, text: 'Deeper' },
  ]);
  assert.equal(r.alignment, 'NO');
  assert.match(r.reasoning, /^2 headings skip a level/);
  assert.match(r.reasoning, /H3 "Too deep" follows H1 "Title"/);
  assert.match(r.reasoning, /H5 "Deeper" follows H2 "Ok"/);
});

test('link-text: vague text, empty text and bare URLs fail; good text passes', () => {
  const r = checkLinkText([
    { text: 'Read more ›', href: '/a' },
    { text: 'Click here', href: '/b' },
    { text: '', href: '/c' },
    { text: 'https://www.adobe.com/', href: 'https://www.adobe.com/' },
    { text: 'Read the 2025 roundup', href: '/d' },
    { text: 'More about Edge Delivery', href: '/e' },
  ]);
  assert.equal(r.alignment, 'NO');
  assert.match(r.reasoning, /^4 of 6 links/);
  assert.match(r.reasoning, /"Read more ›" \(to \/a\)/);
  assert.match(r.reasoning, /a link to \/c has no text/);
  assert.match(r.reasoning, /a bare URL/);
  assert.doesNotMatch(r.reasoning, /roundup|Edge Delivery/);
  assert.equal(checkLinkText([]).alignment, 'NA');
  assert.equal(checkLinkText([{ text: 'Contact our team', href: '/contact' }]).alignment, 'YES');
});

test('placeholder-text: finds markers with a snippet and location; ignores lower-case prose', () => {
  const r = checkPlaceholders([
    { text: 'Pricing is TBD until the launch.', where: 'in section 1' },
    { text: 'Call us at [insert phone number] today.', where: 'in the "cards" block, section 2' },
    { text: 'My todo list is long. Totally fine.', where: 'in section 3' },
  ]);
  assert.equal(r.alignment, 'NO');
  assert.match(r.reasoning, /^2 placeholders found/);
  assert.match(r.reasoning, /"TBD" in section 1: …Pricing is TBD until the launch\.…/);
  assert.match(r.reasoning, /"\[insert phone number\]" in the "cards" block, section 2/);
  assert.equal(checkPlaceholders([{ text: 'All done.', where: 'x' }]).alignment, 'YES');
});

test('blog-metadata: NA off the blog, YES when complete, NO listing every problem', () => {
  assert.equal(checkBlogMetadata('/en/about', {}).alignment, 'NA');
  assert.equal(checkBlogMetadata('/en/blog', {}).alignment, 'NA');
  assert.equal(checkBlogMetadata('/en/blog/x/y', {}).alignment, 'NA');
  assert.equal(checkBlogMetadata('/en/blogroll/post', {}).alignment, 'NA');
  assert.equal(checkBlogMetadata('/0-sandbox/demo/blog/post', {}).alignment, 'NO');
  const ok = checkBlogMetadata('/en/blog/post', { author: 'Tad Reeves', date: 'Oct 29, 2025', category: 'AEM News' });
  assert.equal(ok.alignment, 'YES');
  assert.equal(checkBlogMetadata('/zh-cn/blog/post', { author: 'A', date: '24 February 2025', category: 'C' }).alignment, 'YES');
  const r = checkBlogMetadata('/en/blog/post', { author: ' ', date: 'next Tuesday' });
  assert.equal(r.alignment, 'NO');
  assert.match(r.reasoning, /author is missing; date "next Tuesday" is not a date the site can read; category is missing/);
});

test('block-code: NO for 404s, NA for unreachable, YES when all exist', () => {
  assert.equal(checkBlockCode([], {}).alignment, 'NA');
  assert.equal(checkBlockCode(['cards', 'cards', 'hero'], { cards: true, hero: true }).alignment, 'YES');
  const no = checkBlockCode(['cards', 'cardz', 'promo'], { cards: true, cardz: false, promo: null });
  assert.equal(no.alignment, 'NO');
  assert.match(no.reasoning, /^1 block name has no code/);
  assert.match(no.reasoning, /"cardz"/);
  const na = checkBlockCode(['cards', 'promo'], { cards: true, promo: null });
  assert.equal(na.alignment, 'NA');
  assert.match(na.reasoning, /Could not reach/);
});

test('long lists are capped for every check', () => {
  const links = Array.from({ length: MAX_LISTED + 3 }, (_, i) => ({ text: 'here', href: `/p${i}` }));
  assert.match(checkLinkText(links).reasoning, /; and 3 more\.$/);
});

test('singular wording when one item fails', () => {
  assert.match(checkLinkText([{ text: 'here', href: '/a' }, { text: 'Contact us', href: '/b' }]).reasoning, /^1 of 2 links has/);
});

test('fix-it list: suggestions list EVERY problem, numbered, one per line', () => {
  const images = Array.from({ length: MAX_LISTED + 2 }, (_, i) => ({ src: `/m${i + 1}.png`, alt: '' }));
  const r = checkImageAlt(images);
  assert.match(r.reasoning, /and 2 more\.$/);
  const lines = r.suggestions.split('\n');
  assert.ok(lines.includes(`All ${MAX_LISTED + 2} to fix:`));
  assert.match(lines.at(-1), new RegExp(`^${MAX_LISTED + 2}\\. image ${MAX_LISTED + 2} of ${MAX_LISTED + 2} .*\\(m${MAX_LISTED + 2}\\.png\\)$`));
  assert.equal(withFixList('Fix it.', ['a', 'b']), 'Fix it.\n\nAll 2 to fix:\n1. a\n2. b');
});

test('fragment-links: NA when none left unloaded, NO for missing or unloadable, NA when unreachable', () => {
  assert.equal(checkFragmentLinks([], {}).alignment, 'NA');
  const r = checkFragmentLinks([
    { href: '/fragments/gone', path: '/fragments/gone', section: 2 },
    { href: 'https://other.example/fragments/x', path: '/fragments/x', section: 3 },
    { href: '', path: '', section: 4 },
  ], { '/fragments/gone': false, '/fragments/x': true });
  assert.equal(r.alignment, 'NO');
  assert.match(r.reasoning, /^3 fragments show nothing on the page/);
  assert.match(r.reasoning, /"\/fragments\/gone" \(section 2\) does not exist/);
  assert.match(r.reasoning, /exists but did not load/);
  assert.match(r.reasoning, /a fragment block \(section 4\) has no link/);
  assert.match(r.suggestions, /All 3 to fix:\n1\. /);
  const down = checkFragmentLinks([{ href: '/fragments/a', path: '/fragments/a' }], { '/fragments/a': null });
  assert.equal(down.alignment, 'NA');
  assert.match(checkFragmentLinks([{ href: '/f', path: '/f' }], { '/f': false }).reasoning, /^1 fragment shows nothing/);
});
