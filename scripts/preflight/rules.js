/*
 * Preflight RULES: each function takes plain data and returns one check result.
 * preflight.js reads the page and calls these; it never decides pass or fail itself.
 * There is no DOM or network here, so every rule runs under `node --test`
 * (test/preflight/*.test.mjs; run them with npm run test:preflight).
 *
 * Every rule returns the shape Adobe's crawler expects from window.aem.preflight():
 *   id          stable machine name, e.g. 'heading-order'
 *   title       what the editor's Preflight panel shows as the check's name
 *   alignment   'YES' passed, 'NO' failed (blocks Publish when the gate is on),
 *               'NA' does not apply to this page (never blocks)
 *   reasoning   one sentence for the author: what we found, and where
 *   suggestions optional: how to fix it, only on NO
 *
 * Writing style for reasoning/suggestions: say where the problem is in words an author can
 * find in the editor (block name, section number, file name), and how to fix it.
 */

export const IMAGE_ALT_ID = 'image-alt-text';
export const IMAGE_ALT_TITLE = 'Images: every content image has alt text';
// The most problems any one result names; the rest become "and N more" (see listUpTo).
export const MAX_LISTED = 10;

/**
 * The fix-it list: EVERY problem, numbered, one per line, added to the end of suggestions.
 * Why: the reasoning names at most MAX_LISTED problems so the panel stays readable. The
 * suggestions text is shown in full in the panel's "View suggestions" dialog, and its
 * "Copy suggestion" button copies it with the line breaks kept, so an author can paste the
 * whole list into a notepad and work through it. (On screen the panel joins the lines into
 * one paragraph; the numbers keep it readable there too.)
 * @param {string} advice how to fix one problem
 * @param {string[]} items every problem found
 */
export function withFixList(advice, items) {
  const lines = items.map((item, i) => `${i + 1}. ${item}`).join('\n');
  return `${advice}\n\nAll ${items.length} to fix:\n${lines}`;
}

/**
 * Describe where an image sits, in words an author can find in the editor.
 * @param {{ src?: string, block?: string, section?: number }} img
 * @param {number} index 1-based position among all content images
 * @param {number} total number of content images
 */
export function describeImage(img, index, total) {
  let file = '';
  try {
    // new URL(src, base) handles relative srcs ("./media_123.png"); the base is never fetched.
    // pathname.split('/').pop() is the file name; decodeURIComponent turns %20 back into spaces.
    file = decodeURIComponent(new URL(img.src, 'https://example.invalid/').pathname.split('/').pop());
  } catch {
    file = ''; // Malformed src or bad % escape: describe the image without a file name.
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
  // id and title are the same in every result, so build them once and spread them in.
  const base = { id: IMAGE_ALT_ID, title: IMAGE_ALT_TITLE };
  // No images: the rule does not apply, so NA rather than a meaningless YES.
  if (!images || images.length === 0) {
    return { ...base, alignment: 'NA', reasoning: 'The page content has no images.' };
  }
  const missing = [];
  images.forEach((img, i) => {
    // null (no alt attribute), '' (empty) and '   ' (whitespace) all count as missing.
    // (alt="" is valid HTML for a purely decorative image, but this site treats decoration
    // as icons, which the collector already skips; every other image needs real alt text.)
    if (!img.alt || !img.alt.trim()) missing.push(describeImage(img, i + 1, images.length));
  });
  if (missing.length === 0) {
    const n = images.length;
    // "1 image has" / "3 images have": singular and plural wording.
    return { ...base, alignment: 'YES', reasoning: `All ${n} image${n === 1 ? ' has' : 's have'} alt text.` };
  }
  // Keep the panel readable on image-heavy pages: name the first few, count the rest.
  const shown = missing.slice(0, MAX_LISTED).join('; ');
  const more = missing.length > MAX_LISTED ? `; and ${missing.length - MAX_LISTED} more` : '';
  return {
    ...base,
    alignment: 'NO',
    reasoning: `${missing.length} of ${images.length} images ${missing.length === 1 ? 'has' : 'have'} no alt text: ${shown}${more}.`,
    suggestions: withFixList('Select each image listed and add alt text that says what the image shows, '
      + 'as you would describe it to someone who cannot see it.', missing),
  };
}

/** Join items for a reasoning string: the first MAX_LISTED, then "and N more". */
export function listUpTo(items) {
  const more = items.length > MAX_LISTED ? `; and ${items.length - MAX_LISTED} more` : '';
  return `${items.slice(0, MAX_LISTED).join('; ')}${more}`;
}

/**
 * Put author text in quotes for a reasoning string: whitespace collapsed to single spaces,
 * and cut to n characters with "…" so one long paragraph cannot flood the panel.
 */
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
  // One heading cannot skip anything.
  if (!headings || headings.length < 2) {
    return { ...base, alignment: 'NA', reasoning: 'Fewer than two headings on the page.' };
  }
  const skips = [];
  // Compare each heading with the one before it (so start at the second).
  for (let i = 1; i < headings.length; i += 1) {
    const prev = headings[i - 1];
    const cur = headings[i];
    // Going DOWN more than one level is a skip: H2 -> H4. H2 -> H3, H4 -> H2 are fine.
    // The first heading may be any level: Adobe's built-in h1-count check owns the H1.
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
    suggestions: withFixList('Change each heading listed to one level below the heading before it, '
      + 'for example H3 after an H2. Screen reader users navigate by these levels.', skips),
  };
}

// Link texts that say nothing about the destination, compared lower-cased after the
// trailing punctuation and arrows are removed ("Read more ›" -> "read more").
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
    // t: the text as shown, whitespace tidied. norm: lower-case, trailing ". ! … : > › » → -"
    // and spaces stripped, for comparing with the list. The u flag lets the regex read
    // characters like › and → correctly.
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    const norm = t.toLowerCase().replace(/[\s.!…:>›»→-]+$/u, '');
    // Three ways to fail: no text at all (e.g. an image link with no alt), a vague phrase,
    // or a bare URL as the text ("https://..." or "www...." with no spaces).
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
    suggestions: withFixList('Rewrite each link so its text names the destination, for example '
      + '"Read the 2025 roundup" instead of "Read more".', bad),
  };
}

/*
 * What counts as a placeholder. Two alternatives, joined by |:
 * 1. \b(TODO|TBD|TBC|FIXME|XXX+)\b  the capitalised markers as whole words (\b = word edge),
 *    XXX+ meaning three or more X. Case-sensitive, so "todo list" in a sentence passes.
 * 2. \[(?:Insert|Add|Placeholder|TK)\b[^\]]*\]  bracketed notes such as "[Insert quote here]"
 *    or "[TK stats]": an opening bracket, one of those words, then anything up to "]".
 * The g flag lets matchAll find every match in a chunk, not just the first.
 */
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
      // m[0] is the matched text and m.index where it starts. Show 25 characters either
      // side so the author can find it on the page.
      const start = Math.max(0, m.index - 25);
      const snippet = text.slice(start, m.index + m[0].length + 25).replace(/\s+/g, ' ').trim();
      found.push(`${quote(m[0])} ${where}: …${snippet}…`);
    });
  });
  // No NA case: every page has text (or none, which is also "no placeholders").
  if (found.length === 0) {
    return { ...base, alignment: 'YES', reasoning: 'No TODO, TBD, XXX or [insert …] placeholders found.' };
  }
  return {
    ...base,
    alignment: 'NO',
    reasoning: `${found.length} placeholder${found.length === 1 ? '' : 's'} found: ${listUpTo(found)}.`,
    suggestions: withFixList('Replace each placeholder with the final text, or remove it.', found),
  };
}

// "/blog/" followed by one more path segment and nothing after it:
// /en/blog/my-post matches; /en/blog (the listing page) and /en/blog/2025/x do not.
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
  // Collect every problem so the author fixes them in one go.
  // meta?.author?.trim(): safe when meta or the value is missing; '' and '   ' count as missing.
  const problems = [];
  if (!meta?.author?.trim()) problems.push('author is missing');
  if (!meta?.date?.trim()) problems.push('date is missing');
  // Date.parse returns NaN for text it cannot read as a date ("next Tuesday"), and the
  // blog listing sorts by this date, so an unreadable one is a problem too.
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
  // Each block type once: five "cards" blocks are one question, "does cards exist?".
  const unique = [...new Set(names || [])];
  if (unique.length === 0) {
    return { ...base, alignment: 'NA', reasoning: 'The page has no blocks.' };
  }
  // Sort the names into "definitely missing" (404) and "could not tell".
  const missing = unique.filter((n) => exists[n] === false);
  const unknown = unique.filter((n) => exists[n] === null || exists[n] === undefined);
  // A definite 404 wins: that is an author mistake (usually a typo in the block name).
  if (missing.length) {
    return {
      ...base,
      alignment: 'NO',
      reasoning: `${missing.length} block name${missing.length === 1 ? ' has' : 's have'} no code on this site, `
        + `so ${missing.length === 1 ? 'it renders' : 'they render'} as plain text: ${listUpTo(missing.map((n) => quote(n)))}.`,
      suggestions: withFixList('Check the block name in the first cell of each table listed against the '
        + 'Blocks library, or ask a developer to build it.', missing.map((n) => quote(n))),
    };
  }
  // Otherwise, if we could not ask about some, say so without blocking.
  if (unknown.length) {
    return {
      ...base,
      alignment: 'NA',
      reasoning: `Could not reach the site code to check ${listUpTo(unknown.map((n) => quote(n)))}.`,
    };
  }
  return { ...base, alignment: 'YES', reasoning: `All ${unique.length} block types used here exist: ${unique.join(', ')}.` };
}

/**
 * Every fragment block on the page loads.
 * How a fragment fails here: the fragment block replaces itself with the fragment's content
 * when it loads (blocks/fragment/fragment.js). So any fragment block still on the rendered
 * page did NOT load, and the author sees an empty gap where content should be.
 * `exists[path]` says whether the target page exists: true, false (404) or null (unreachable).
 * @param {Array<{ href: string, path: string, section?: number }>} fragments the unloaded ones
 * @param {Record<string, boolean|null>} exists
 */
export function checkFragmentLinks(fragments, exists) {
  const base = { id: 'fragment-links', title: 'Fragments: every fragment on the page loads' };
  if (!fragments || fragments.length === 0) {
    return { ...base, alignment: 'NA', reasoning: 'Every fragment on the page loaded, or the page has none.' };
  }
  const problems = [];
  const unknown = [];
  fragments.forEach(({ href, path, section }) => {
    const where = section ? ` (section ${section})` : '';
    if (!href) problems.push(`a fragment block${where} has no link`);
    else if (exists[path] === false) problems.push(`${quote(href)}${where} does not exist`);
    // The page exists but the block still did not load it: usually a full URL to another
    // site, or a link the fragment code cannot read. Either way the author sees nothing.
    else if (exists[path] === true) problems.push(`${quote(href)}${where} exists but did not load; link to its path, such as /fragments/name`);
    else unknown.push(quote(href));
  });
  if (problems.length) {
    return {
      ...base,
      alignment: 'NO',
      reasoning: `${problems.length} fragment${problems.length === 1 ? ' shows' : 's show'} nothing on the page: ${listUpTo(problems)}.`,
      suggestions: withFixList('Fix the link in each fragment block listed so it points at a fragment page '
        + 'that exists on this site, or remove the block.', problems),
    };
  }
  // Only "could not tell" left: an outage, not the author's doing.
  return { ...base, alignment: 'NA', reasoning: `Could not reach the site to check ${listUpTo(unknown)}.` };
}
