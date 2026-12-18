/*
 * Experience Workspace (da.live) Preflight: arbory-da's site code checks.
 *
 * HOW THIS FILE GETS CALLED
 * 1. An author runs Preflight (or clicks Publish with editor.enforcePreflight on).
 * 2. The editor asks Adobe's Experience Context API to evaluate the page's
 *    {branch}--arbory-da--arbory-digital-inc.preview.da.live URL.
 * 3. If that host belongs to an Active brand, Adobe's crawler (headless Chrome) opens the
 *    page, lets our normal scripts decorate it, then calls window.aem.preflight().
 * 4. scripts/scripts.js defines that function as "import this file and run its default export".
 *    So this file is only downloaded by the crawler, never by a normal visitor.
 *
 * WHAT IT RETURNS
 * An array of results, one per check, in the shape Adobe expects:
 *   { id, title, alignment: 'YES' | 'NO' | 'NA', reasoning, suggestions? }
 * Any 'NO' blocks Publish when the gate is on. 'NA' means "not applicable" and never blocks.
 *
 * HOW IT IS SPLIT
 * - This file reads the rendered page (the DOM) and turns it into plain data.
 * - rules.js holds the rules: plain data in, one result out. No DOM there, so the rules
 *   can be unit-tested in node (npm run test:preflight).
 */

// getMetadata reads <meta name="..."> tags; the same helper the rest of the site uses.
import { getMetadata } from '../aem.js';
// One rule per check. Each takes plain data and returns one result object.
import {
  checkImageAlt, checkHeadingOrder, checkLinkText,
  checkPlaceholders, checkBlogMetadata, checkBlockCode, checkFragmentLinks,
} from './rules.js';

/*
 * preview.da.live (the host the crawler loads) leaves the authored metadata block inside
 * <main>, hidden. On aem.page it is removed. Its text ("Title", "Description", ...) is not
 * page content, so every collector below skips anything inside these selectors.
 */
const NOT_CONTENT = '.metadata, .section-metadata';

// True when an element is real page content, not inside the hidden metadata block.
const isContent = (el) => !el.closest(NOT_CONTENT);

// The page's sections: each direct <div> child of <main> is one section.
const sectionsOf = (main) => [...main.querySelectorAll(':scope > div')];

// 1-based number of the section that contains `el`, or undefined if none does.
// (findIndex returns -1 when not found; -1 + 1 = 0, and `0 || undefined` gives undefined.)
const sectionNumber = (sections, el) => sections.findIndex((s) => s.contains(el)) + 1 || undefined;

/* ------------------------------------------------------------------------------------------
 * COLLECTORS: read the rendered page and return plain data for one rule each.
 * They are exported so they could be tested in a browser later; today they are tested
 * end to end through Adobe's API on the demo pages.
 * ---------------------------------------------------------------------------------------- */

/**
 * Every content image, with where it sits, for the image alt text rule.
 * Icons (<span class="icon"><img>) are skipped: they are decorative by design.
 * @returns {Array<{ src: string, alt: string|null, block: string, section?: number }>}
 */
export function collectImages(doc) {
  const main = doc.querySelector('main');
  if (!main) return []; // No <main> (an odd page): nothing to check.
  const sections = sectionsOf(main);
  return [...main.querySelectorAll('img')]
    .filter((img) => !img.closest('.icon') && isContent(img))
    .map((img) => ({
      src: img.getAttribute('src') || '',
      // getAttribute returns null when there is no alt attribute at all, '' when it is empty.
      // The rule treats both (and whitespace) as missing.
      alt: img.getAttribute('alt'),
      // Block name, e.g. "cards", so the author can find the image. '' = plain page text.
      block: img.closest('.block')?.dataset.blockName || '',
      section: sectionNumber(sections, img),
    }));
}

/**
 * Every heading in page order, for the heading order rule.
 * @returns {Array<{ level: number, text: string }>} level 1 for H1, 2 for H2, ...
 */
export function collectHeadings(doc) {
  return [...doc.querySelectorAll('main :is(h1, h2, h3, h4, h5, h6)')]
    .filter(isContent)
    // tagName is "H2" etc.; character 1 is the level digit.
    .map((h) => ({ level: Number(h.tagName[1]), text: h.textContent }));
}

/**
 * Every link in the page content, for the link text rule.
 * The text is what a screen reader would announce: aria-label if set, otherwise the visible
 * text, otherwise the alt text of an image inside the link (an image-only link).
 * @returns {Array<{ text: string, href: string }>}
 */
export function collectLinks(doc) {
  return [...doc.querySelectorAll('main a[href]')]
    .filter(isContent)
    .map((a) => ({
      text: a.getAttribute('aria-label') || a.textContent.trim() || a.querySelector('img')?.alt || '',
      href: a.getAttribute('href'),
    }));
}

/**
 * The page's text in chunks, each labelled with where it is, for the placeholder rule.
 * One chunk per paragraph/heading/list in default content, and one per block.
 * After decoration a section holds wrapper <div>s (default-content-wrapper, cards-wrapper,
 * ...), so `:scope > div > *` reaches the paragraphs and blocks inside them;
 * `:scope > *:not(div)` catches anything left directly in the section.
 * @returns {Array<{ text: string, where: string }>}
 */
export function collectText(doc) {
  const main = doc.querySelector('main');
  if (!main) return [];
  return sectionsOf(main).flatMap((section, i) => [...section.querySelectorAll(':scope > div > *, :scope > *:not(div)')]
    // Skip the metadata block itself as well as anything inside it.
    .filter((el) => isContent(el) && !el.matches(NOT_CONTENT))
    .map((el) => {
      const block = el.closest('.block')?.dataset.blockName;
      return { text: el.textContent, where: block ? `in the "${block}" block, section ${i + 1}` : `in section ${i + 1}` };
    }));
}

/**
 * The name of every block on the page, in order (duplicates kept), for the block code rule.
 * aem.js sets data-block-name on every block it decorates.
 * @returns {string[]}
 */
export function collectBlockNames(doc) {
  return [...doc.querySelectorAll('main .block')]
    .filter((b) => isContent(b) && !b.matches(NOT_CONTENT))
    .map((b) => b.dataset.blockName)
    .filter(Boolean);
}

/**
 * Every fragment block that is still on the rendered page, which means it did not load:
 * a loaded fragment block replaces itself with the fragment's content (fragment.js).
 * The fragment block reads its link, or else its text, as the path; we do the same.
 * `path` is the link reduced to a path on this site, for asking whether it exists.
 * @returns {Array<{ href: string, path: string, section?: number }>}
 */
export function collectFragments(doc) {
  const main = doc.querySelector('main');
  if (!main) return [];
  const sections = sectionsOf(main);
  return [...main.querySelectorAll('.fragment')]
    .filter(isContent)
    .map((block) => {
      const href = (block.querySelector('a')?.getAttribute('href') || block.textContent).trim();
      let path = '';
      try {
        path = href ? new URL(href, window.location.href).pathname : '';
      } catch {
        path = ''; // Not a URL at all: the rule reports it as a link that did not load.
      }
      return { href, path, section: sectionNumber(sections, block) };
    });
}

/**
 * Ask the site whether each URL exists, with a HEAD request (headers only, no body).
 * The answer per URL is true (2xx), false (404) or null (could not tell: an error, a
 * timeout or another status). Shared by the block code and fragment checks. Each request
 * may take 2 s at most, so the checks stay inside their 3 s budget below.
 * @param {string[]} urls
 * @returns {Promise<Record<string, boolean|null>>} keyed by the URL as given
 */
async function urlsExist(urls) {
  // new Set(...) drops duplicates, so the same URL is asked about once.
  const entries = await Promise.all([...new Set(urls)].map(async (url) => {
    try {
      const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(2000) });
      if (r.ok) return [url, true];
      return [url, r.status === 404 ? false : null];
    } catch {
      return [url, null]; // Network failure or the 2 s timeout fired.
    }
  }));
  return Object.fromEntries(entries); // [[url, answer], ...] -> { url: answer, ... }
}

/**
 * Ask the site whether each block's JavaScript exists (through urlsExist). The answer per
 * block name is:
 *   true  - the file exists (HTTP 2xx)
 *   false - it does not (HTTP 404): the author probably typed a block name wrongly
 *   null  - we could not tell (network error, timeout or another status): treated as an
 *           outage by the rule, so it never blocks the author
 * @param {string[]} names
 * @returns {Promise<Record<string, boolean|null>>}
 */
async function blockCodeExists(names) {
  // codeBasePath is '' on a normal site; aem.js sets it.
  const base = window.hlx?.codeBasePath || '';
  const url = (n) => `${base}/blocks/${n}/${n}.js`;
  const answers = await urlsExist(names.map(url));
  // Re-key the answers by block name, which is what the rule works with.
  return Object.fromEntries(names.map((n) => [n, answers[url(n)]]));
}

/**
 * Whether each unloaded fragment's page exists, keyed by its path. Asks for the same
 * "path.plain.html" the fragment block itself loads.
 * @param {Array<{ path: string }>} fragments
 * @returns {Promise<Record<string, boolean|null>>}
 */
async function fragmentsExist(fragments) {
  const paths = fragments.map((fr) => fr.path).filter(Boolean);
  const answers = await urlsExist(paths.map((p) => `${p}.plain.html`));
  return Object.fromEntries(paths.map((p) => [p, answers[`${p}.plain.html`]]));
}

/* ------------------------------------------------------------------------------------------
 * THE RUNNER: every check answers quickly, and never crashes the whole run.
 * ---------------------------------------------------------------------------------------- */

/*
 * Adobe's crawler waits about 5 s for window.aem.preflight() to answer (we measured it:
 * a check that waited 4 s passed, one that waited 5 s did not). If we are too slow, Adobe
 * throws away EVERY result and shows one NO, "did not complete in time", which blocks
 * Publish and hides the real findings. So each check gets 3 s, then gives up with NA.
 * The checks run at the same time, so 3 s is the total, not 3 s each.
 */
export const CHECK_BUDGET_MS = 3000;

/**
 * Run one check safely.
 * - Normal case: returns the check's own result.
 * - The check throws (a bug in our code): returns NA with the error message.
 * - The check takes longer than budgetMs: returns NA, "took longer than 3 s".
 * Either way an author is never blocked by our mistake or our slowness.
 * @param {string} id the check's id, used only if we have to answer on its behalf
 * @param {string} title the check's title, likewise
 * @param {() => object | Promise<object>} fn the check itself
 * @param {number} budgetMs how long to wait for it
 */
async function run(id, title, fn, budgetMs = CHECK_BUDGET_MS) {
  let timer;
  // A promise that resolves to an NA result when the budget runs out.
  const tooSlow = new Promise((resolve) => {
    timer = setTimeout(() => resolve({
      id, title, alignment: 'NA', reasoning: `The check took longer than ${budgetMs / 1000} s, so it was skipped.`,
    }), budgetMs);
  });
  try {
    // Promise.race settles with whichever finishes first: the check or the timer.
    // Promise.resolve().then(fn) turns a check that throws synchronously into a rejected
    // promise, so the catch below handles both kinds of failure.
    return await Promise.race([Promise.resolve().then(fn), tooSlow]);
  } catch (e) {
    return {
      id, title, alignment: 'NA', reasoning: `The check could not run: ${e?.message || e}`,
    };
  } finally {
    clearTimeout(timer); // Always stop the timer, so it does not fire after we answered.
  }
}

/* ------------------------------------------------------------------------------------------
 * ENTRY POINT: what window.aem.preflight() runs.
 * ---------------------------------------------------------------------------------------- */

/**
 * Run every check in parallel and return their results in a fixed order.
 * To add a check: write a rule in rules.js (plus tests), a collector here if it needs new
 * data from the page, and one more run(...) line below.
 * @returns {Promise<object[]>}
 */
export default async function preflight() {
  const doc = document;
  // Collected once up front because the block code check needs the names before it fetches.
  const blocks = collectBlockNames(doc);
  const fragments = collectFragments(doc);
  return Promise.all([
    run('image-alt-text', 'Images: every content image has alt text', () => checkImageAlt(collectImages(doc))),
    run('heading-order', 'Headings: no skipped levels', () => checkHeadingOrder(collectHeadings(doc))),
    run('link-text', 'Links: text says where the link goes', () => checkLinkText(collectLinks(doc))),
    run('placeholder-text', 'Text: no placeholders left in', () => checkPlaceholders(collectText(doc))),
    run('blog-metadata', 'Blog posts: author, date and category are set', () => checkBlogMetadata(
      // The page path without ".html", e.g. "/en/blog/my-post"; the rule decides if it is a post.
      window.location.pathname.replace(/\.html$/, ''),
      { author: getMetadata('author'), date: getMetadata('date'), category: getMetadata('category') },
    )),
    run('block-code', 'Blocks: every block on the page exists', async () => checkBlockCode(blocks, await blockCodeExists(blocks))),
    run('fragment-links', 'Fragments: every fragment on the page loads', async () => checkFragmentLinks(fragments, await fragmentsExist(fragments))),
  ]);
}
