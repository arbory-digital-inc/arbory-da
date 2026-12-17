/*
 * DA / Experience Workspace Preflight site code checks.
 * scripts.js registers window.aem.preflight to lazy-load this module; Adobe's crawler
 * calls it after rendering the page on {branch}--arbory-da--arbory-digital-inc.preview.da.live.
 */
import { checkImageAlt } from './rules.js';

/** Collect the content images of the page, skipping icons (decorative by design). */
export function collectImages(doc) {
  const main = doc.querySelector('main');
  if (!main) return [];
  const sections = [...main.querySelectorAll(':scope > div')];
  return [...main.querySelectorAll('img')]
    .filter((img) => !img.closest('.icon'))
    .map((img) => {
      const section = sections.findIndex((s) => s.contains(img));
      return {
        src: img.getAttribute('src') || '',
        alt: img.getAttribute('alt'),
        block: img.closest('.block')?.dataset.blockName || '',
        section: section >= 0 ? section + 1 : undefined,
      };
    });
}

/** Run one check; a bug in our code reports NA with the error, never blocks an author. */
async function run(id, title, fn) {
  try {
    return await fn();
  } catch (e) {
    return {
      id, title, alignment: 'NA', reasoning: `The check could not run: ${e?.message || e}`,
    };
  }
}

export default async function preflight() {
  const checks = [
    run('image-alt-text', 'Images: every content image has alt text', () => checkImageAlt(collectImages(document))),
    // TEMPORARY: crawler runtime probe (handoff TODO 5). Remove before the seminar.
    run('runtime-probe', 'Probe: crawler runtime (temporary)', async () => (await import('./probe.js')).default(document)),
  ];
  return Promise.all(checks);
}
