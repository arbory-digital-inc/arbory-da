/*
 * Pure Preflight rules: plain data in, a SiteCodeCheckResult out.
 * No DOM, no network, so they run under `node --test` (see test/preflight).
 *
 * Result shape expected by Adobe's crawler (window.aem.preflight):
 *   { id, title, alignment: 'YES' | 'NO' | 'NA', reasoning, suggestions? }
 */

export const IMAGE_ALT_ID = 'image-alt-text';
export const IMAGE_ALT_TITLE = 'Images: every content image has alt text';
export const MAX_LISTED = 10;

/**
 * Describe where an image sits, in words an author can find in the editor.
 * @param {{ src?: string, block?: string, section?: number }} img
 * @param {number} index 1-based position among all content images
 * @param {number} total number of content images
 */
export function describeImage(img, index, total) {
  let file = '';
  try {
    file = decodeURIComponent(new URL(img.src, 'https://example.invalid/').pathname.split('/').pop());
  } catch {
    file = '';
  }
  const where = img.block ? `in the "${img.block}" block` : 'in the page text';
  const section = img.section ? `, section ${img.section}` : '';
  return `image ${index} of ${total} ${where}${section}${file ? ` (${file})` : ''}`;
}

/**
 * Every content image needs non-empty alt text.
 * Lists every offending image in one result so authors fix them all at once.
 * @param {Array<{ src?: string, alt?: string | null, block?: string, section?: number }>} images
 */
export function checkImageAlt(images) {
  const base = { id: IMAGE_ALT_ID, title: IMAGE_ALT_TITLE };
  if (!images || images.length === 0) {
    return { ...base, alignment: 'NA', reasoning: 'The page content has no images.' };
  }
  const missing = [];
  images.forEach((img, i) => {
    if (!img.alt || !img.alt.trim()) missing.push(describeImage(img, i + 1, images.length));
  });
  if (missing.length === 0) {
    const n = images.length;
    return { ...base, alignment: 'YES', reasoning: `All ${n} image${n === 1 ? ' has' : 's have'} alt text.` };
  }
  // Keep the panel readable on image-heavy pages: name the first few, count the rest.
  const shown = missing.slice(0, MAX_LISTED).join('; ');
  const more = missing.length > MAX_LISTED ? `; and ${missing.length - MAX_LISTED} more` : '';
  return {
    ...base,
    alignment: 'NO',
    reasoning: `${missing.length} of ${images.length} images have no alt text: ${shown}${more}.`,
    suggestions: 'Select each image listed and add alt text that says what the image shows, '
      + 'as you would describe it to someone who cannot see it.',
  };
}
