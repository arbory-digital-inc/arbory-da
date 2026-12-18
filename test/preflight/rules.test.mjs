// npm run test:preflight (node --test; outside the browser runner's *.test.js glob)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkImageAlt, describeImage, IMAGE_ALT_ID, MAX_LISTED,
} from '../../scripts/preflight/rules.js';

test('no images is NA', () => {
  const r = checkImageAlt([]);
  assert.equal(r.alignment, 'NA');
  assert.equal(r.id, IMAGE_ALT_ID);
  assert.equal(r.suggestions, undefined);
});

test('all images with alt is YES', () => {
  const r = checkImageAlt([{ src: '/a.png', alt: 'A team photo' }, { src: '/b.png', alt: 'Logo' }]);
  assert.equal(r.alignment, 'YES');
  assert.match(r.reasoning, /All 2 images have alt text/);
});

test('singular wording for one image', () => {
  assert.match(checkImageAlt([{ src: '/a.png', alt: 'x' }]).reasoning, /All 1 image has alt text/);
});

test('missing, empty and whitespace alt all fail, and every one is listed', () => {
  const r = checkImageAlt([
    {
      src: '/media_1.png', alt: null, block: 'cards', section: 2,
    },
    { src: '/ok.png', alt: 'fine' },
    { src: '/media_2.jpeg?width=750', alt: '', section: 1 },
    { src: '/back%20to%20roots.jpg', alt: '' },
    {
      src: '/media_3.png', alt: '   ', block: 'hero', section: 1,
    },
  ]);
  assert.equal(r.alignment, 'NO');
  assert.match(r.reasoning, /^4 of 5 images have no alt text/);
  assert.match(r.reasoning, /image 1 of 5 in the "cards" block, section 2 \(media_1\.png\)/);
  assert.match(r.reasoning, /image 3 of 5 in the page text, section 1 \(media_2\.jpeg\)/);
  assert.match(r.reasoning, /image 5 of 5 in the "hero" block/);
  assert.doesNotMatch(r.reasoning, /ok\.png/);
  assert.match(r.reasoning, /\(back to roots\.jpg\)/);
  assert.ok(r.suggestions);
});

test('long lists name the first MAX_LISTED and count the rest', () => {
  const images = Array.from({ length: MAX_LISTED + 5 }, (_, i) => ({ src: `/m${i + 1}.png`, alt: '' }));
  const r = checkImageAlt(images);
  assert.match(r.reasoning, new RegExp(`\\(m${MAX_LISTED}\\.png\\); and 5 more\\.$`));
  assert.doesNotMatch(r.reasoning, new RegExp(`m${MAX_LISTED + 1}\\.png`));
});

test('describeImage survives an unparsable src', () => {
  assert.equal(describeImage({ src: 'http://[bad' }, 1, 1), 'image 1 of 1 in the page text');
});
