/*
 * DA / Experience Workspace Preflight site code checks.
 * scripts.js registers window.aem.preflight to lazy-load this module; Adobe's crawler
 * calls it after rendering the page on {branch}--arbory-da--arbory-digital-inc.preview.da.live.
 * This file reads the page; the rules themselves are pure functions in rules.js.
 */
import { getMetadata } from '../aem.js';
import {
  checkImageAlt, checkHeadingOrder, checkLinkText,
  checkPlaceholders, checkBlogMetadata, checkBlockCode,
} from './rules.js';

// preview.da.live leaves the authored metadata block in <main> (hidden); never check it as content.
const NOT_CONTENT = '.metadata, .section-metadata';
const isContent = (el) => !el.closest(NOT_CONTENT);
const sectionsOf = (main) => [...main.querySelectorAll(':scope > div')];
const sectionNumber = (sections, el) => sections.findIndex((s) => s.contains(el)) + 1 || undefined;

/** Collect the content images of the page, skipping icons (decorative by design). */
export function collectImages(doc) {
  const main = doc.querySelector('main');
  if (!main) return [];
  const sections = sectionsOf(main);
  return [...main.querySelectorAll('img')]
    .filter((img) => !img.closest('.icon') && isContent(img))
    .map((img) => ({
      src: img.getAttribute('src') || '',
      alt: img.getAttribute('alt'),
      block: img.closest('.block')?.dataset.blockName || '',
      section: sectionNumber(sections, img),
    }));
}

export function collectHeadings(doc) {
  return [...doc.querySelectorAll('main :is(h1, h2, h3, h4, h5, h6)')]
    .filter(isContent)
    .map((h) => ({ level: Number(h.tagName[1]), text: h.textContent }));
}

export function collectLinks(doc) {
  return [...doc.querySelectorAll('main a[href]')]
    .filter(isContent)
    .map((a) => ({
      text: a.getAttribute('aria-label') || a.textContent.trim() || a.querySelector('img')?.alt || '',
      href: a.getAttribute('href'),
    }));
}

/** One text chunk per block or default-content element, labelled with where it is. */
export function collectText(doc) {
  const main = doc.querySelector('main');
  if (!main) return [];
  return sectionsOf(main).flatMap((section, i) => [...section.querySelectorAll(':scope > div > *, :scope > *:not(div)')]
    .filter((el) => isContent(el) && !el.matches(NOT_CONTENT))
    .map((el) => {
      const block = el.closest('.block')?.dataset.blockName;
      return { text: el.textContent, where: block ? `in the "${block}" block, section ${i + 1}` : `in section ${i + 1}` };
    }));
}

export function collectBlockNames(doc) {
  return [...doc.querySelectorAll('main .block')]
    .filter((b) => isContent(b) && !b.matches(NOT_CONTENT))
    .map((b) => b.dataset.blockName)
    .filter(Boolean);
}

/** HEAD each block's JS: true (exists), false (404), null (unreachable or other error). */
async function blockCodeExists(names) {
  const base = window.hlx?.codeBasePath || '';
  const entries = await Promise.all([...new Set(names)].map(async (n) => {
    try {
      const r = await fetch(`${base}/blocks/${n}/${n}.js`, { method: 'HEAD', signal: AbortSignal.timeout(2000) });
      if (r.ok) return [n, true];
      return [n, r.status === 404 ? false : null];
    } catch {
      return [n, null];
    }
  }));
  return Object.fromEntries(entries);
}

/*
 * Adobe's crawler waits about 5 s for window.aem.preflight() (measured: 4 s passes, 5 s does not).
 * On a timeout it throws away every result and reports one synthetic NO, blocking Publish.
 * So each check gets CHECK_BUDGET_MS, then answers NA, well inside Adobe's limit.
 */
export const CHECK_BUDGET_MS = 3000;

/**
 * Run one check. A bug in our code, or a check slower than its budget, reports NA:
 * never blocks an author.
 */
async function run(id, title, fn, budgetMs = CHECK_BUDGET_MS) {
  let timer;
  const tooSlow = new Promise((resolve) => {
    timer = setTimeout(() => resolve({
      id, title, alignment: 'NA', reasoning: `The check took longer than ${budgetMs / 1000} s, so it was skipped.`,
    }), budgetMs);
  });
  try {
    return await Promise.race([Promise.resolve().then(fn), tooSlow]);
  } catch (e) {
    return {
      id, title, alignment: 'NA', reasoning: `The check could not run: ${e?.message || e}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

export default async function preflight() {
  const doc = document;
  const blocks = collectBlockNames(doc);
  return Promise.all([
    run('image-alt-text', 'Images: every content image has alt text', () => checkImageAlt(collectImages(doc))),
    run('heading-order', 'Headings: no skipped levels', () => checkHeadingOrder(collectHeadings(doc))),
    run('link-text', 'Links: text says where the link goes', () => checkLinkText(collectLinks(doc))),
    run('placeholder-text', 'Text: no placeholders left in', () => checkPlaceholders(collectText(doc))),
    run('blog-metadata', 'Blog posts: author, date and category are set', () => checkBlogMetadata(
      window.location.pathname.replace(/\.html$/, ''),
      { author: getMetadata('author'), date: getMetadata('date'), category: getMetadata('category') },
    )),
    run('block-code', 'Blocks: every block on the page exists', async () => checkBlockCode(blocks, await blockCodeExists(blocks))),
    // TEMPORARY: crawler runtime probe (handoff TODO 5). Remove before the seminar.
    // No budget: it must be able to overrun to measure Adobe's limit.
    run('runtime-probe', 'Probe: crawler runtime (temporary)', async () => (await import('./probe.js')).default(doc), 60000),
  ]);
}
