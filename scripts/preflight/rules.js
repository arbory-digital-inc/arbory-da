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
    reasoning: `${missing.length} of ${images.length} images ${missing.length === 1 ? 'has' : 'have'} no alt text: ${shown}${more}.`,
    suggestions: 'Select each image listed and add alt text that says what the image shows, '
      + 'as you would describe it to someone who cannot see it.',
  };
}

/** Join items for a reasoning string: the first MAX_LISTED, then "and N more". */
export function listUpTo(items) {
  const more = items.length > MAX_LISTED ? `; and ${items.length - MAX_LISTED} more` : '';
  return `${items.slice(0, MAX_LISTED).join('; ')}${more}`;
}

const quote = (s, n = 60) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return `"${t.length > n ? `${t.slice(0, n - 1)}…` : t}"`;
};

/**
 * Headings must not skip a level on the way down (H2 then H4).
 * Going back up any number of levels is fine.
 * @param {Array<{ level: number, text: string }>} headings in document order
 */
export function checkHeadingOrder(headings) {
  const base = { id: 'heading-order', title: 'Headings: no skipped levels' };
  if (!headings || headings.length < 2) {
    return { ...base, alignment: 'NA', reasoning: 'Fewer than two headings on the page.' };
  }
  const skips = [];
  for (let i = 1; i < headings.length; i += 1) {
    const prev = headings[i - 1];
    const cur = headings[i];
    if (cur.level > prev.level + 1) {
      skips.push(`H${cur.level} ${quote(cur.text)} follows H${prev.level} ${quote(prev.text)}`);
    }
  }
  if (skips.length === 0) {
    return { ...base, alignment: 'YES', reasoning: `All ${headings.length} headings step down one level at a time.` };
  }
  return {
    ...base,
    alignment: 'NO',
    reasoning: `${skips.length} heading${skips.length === 1 ? ' skips' : 's skip'} a level: ${listUpTo(skips)}.`,
    suggestions: 'Change each heading listed to one level below the heading before it, '
      + 'for example H3 after an H2. Screen reader users navigate by these levels.',
  };
}

export const VAGUE_LINK_TEXT = ['click here', 'here', 'click', 'this', 'this link', 'link', 'read more', 'more', 'go'];

/**
 * Link text must say where the link goes.
 * @param {Array<{ text: string, href: string }>} links
 */
export function checkLinkText(links) {
  const base = { id: 'link-text', title: 'Links: text says where the link goes' };
  if (!links || links.length === 0) {
    return { ...base, alignment: 'NA', reasoning: 'The page content has no links.' };
  }
  const bad = [];
  links.forEach(({ text, href }) => {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    const norm = t.toLowerCase().replace(/[\s.!…:>›»→-]+$/u, '');
    if (!t) bad.push(`a link to ${href} has no text`);
    else if (VAGUE_LINK_TEXT.includes(norm)) bad.push(`${quote(t)} (to ${href})`);
    else if (/^(https?:\/\/|www\.)\S+$/i.test(t)) bad.push(`a bare URL ${quote(t)}`);
  });
  if (bad.length === 0) {
    return { ...base, alignment: 'YES', reasoning: `All ${links.length} links have descriptive text.` };
  }
  return {
    ...base,
    alignment: 'NO',
    reasoning: `${bad.length} of ${links.length} links ${bad.length === 1 ? 'has' : 'have'} vague text: ${listUpTo(bad)}.`,
    suggestions: 'Rewrite each link so its text names the destination, for example '
      + '"Read the 2025 roundup" instead of "Read more".',
  };
}

export const PLACEHOLDER_PATTERN = /\b(TODO|TBD|TBC|FIXME|XXX+)\b|\[(?:[Ii]nsert|[Aa]dd|[Pp]laceholder|TK|tk)\b[^\]]*\]/g;

/**
 * No leftover placeholders. Case-sensitive for the capitalised markers, so the word "todo"
 * in a sentence does not count. Lorem ipsum is left to Adobe's built-in check.
 * @param {Array<{ text: string, where: string }>} chunks
 */
export function checkPlaceholders(chunks) {
  const base = { id: 'placeholder-text', title: 'Text: no placeholders left in' };
  const found = [];
  (chunks || []).forEach(({ text, where }) => {
    [...String(text || '').matchAll(PLACEHOLDER_PATTERN)].forEach((m) => {
      const start = Math.max(0, m.index - 25);
      const snippet = text.slice(start, m.index + m[0].length + 25).replace(/\s+/g, ' ').trim();
      found.push(`${quote(m[0])} ${where}: …${snippet}…`);
    });
  });
  if (found.length === 0) {
    return { ...base, alignment: 'YES', reasoning: 'No TODO, TBD, XXX or [insert …] placeholders found.' };
  }
  return {
    ...base,
    alignment: 'NO',
    reasoning: `${found.length} placeholder${found.length === 1 ? '' : 's'} found: ${listUpTo(found)}.`,
    suggestions: 'Replace each placeholder with the final text, or remove it.',
  };
}

export const BLOG_PATH = /\/blog\/[^/]+$/;

/**
 * Blog posts need the metadata the blog hero and listings read.
 * Applies only to pages directly inside a folder named blog (/{lang}/blog/{post}); NA elsewhere.
 * @param {string} path page path, without extension
 * @param {{ author?: string, date?: string, category?: string }} meta
 */
export function checkBlogMetadata(path, meta) {
  const base = { id: 'blog-metadata', title: 'Blog posts: author, date and category are set' };
  if (!BLOG_PATH.test(path || '')) {
    return { ...base, alignment: 'NA', reasoning: 'Not a blog post (applies to pages directly inside a blog folder only).' };
  }
  const problems = [];
  if (!meta?.author?.trim()) problems.push('author is missing');
  if (!meta?.date?.trim()) problems.push('date is missing');
  else if (Number.isNaN(Date.parse(meta.date))) problems.push(`date ${quote(meta.date)} is not a date the site can read`);
  if (!meta?.category?.trim()) problems.push('category is missing');
  if (problems.length === 0) {
    return { ...base, alignment: 'YES', reasoning: `Author, date (${meta.date.trim()}) and category are set.` };
  }
  return {
    ...base,
    alignment: 'NO',
    reasoning: `This blog post's metadata is incomplete: ${problems.join('; ')}.`,
    suggestions: 'In the Metadata block at the end of the page, add rows Author, Date '
      + '(for example "24 February 2025") and Category.',
  };
}

/**
 * Every block on the page has code. `exists[name]` is true, false (404), or null (unreachable).
 * An unreachable code host is an outage, not the author's doing: NA, never NO.
 * @param {string[]} names block names in page order (duplicates allowed)
 * @param {Record<string, boolean|null>} exists
 */
export function checkBlockCode(names, exists) {
  const base = { id: 'block-code', title: 'Blocks: every block on the page exists' };
  const unique = [...new Set(names || [])];
  if (unique.length === 0) {
    return { ...base, alignment: 'NA', reasoning: 'The page has no blocks.' };
  }
  const missing = unique.filter((n) => exists[n] === false);
  const unknown = unique.filter((n) => exists[n] === null || exists[n] === undefined);
  if (missing.length) {
    return {
      ...base,
      alignment: 'NO',
      reasoning: `${missing.length} block name${missing.length === 1 ? ' has' : 's have'} no code on this site, `
        + `so ${missing.length === 1 ? 'it renders' : 'they render'} as plain text: ${listUpTo(missing.map((n) => quote(n)))}.`,
      suggestions: 'Check the block name in the first cell of each table listed against the Blocks library, '
        + 'or ask a developer to build it.',
    };
  }
  if (unknown.length) {
    return {
      ...base,
      alignment: 'NA',
      reasoning: `Could not reach the site code to check ${listUpTo(unknown.map((n) => quote(n)))}.`,
    };
  }
  return { ...base, alignment: 'YES', reasoning: `All ${unique.length} block types used here exist: ${unique.join(', ')}.` };
}
