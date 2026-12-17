/*
 * TEMPORARY crawler runtime probe (handoff TODO 5). Always returns NA, so it never blocks.
 * Reports what Adobe's crawler sees when it calls window.aem.preflight().
 * Page metadata `preflight-probe-delay` (seconds) makes the probe wait that long first,
 * to find how long a check may take before the crawler gives up (expect ~10 s).
 * Remove this file and its entry in preflight.js before the seminar.
 */
import { getMetadata } from '../aem.js';

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

export default async function probe(doc) {
  const t0 = performance.now();
  const delay = Math.min(Number.parseFloat(getMetadata('preflight-probe-delay')) || 0, 60);
  if (delay > 0) await sleep(delay * 1000);

  const nav = performance.getEntriesByType('navigation')[0];
  const resources = performance.getEntriesByType('resource').map((r) => r.name);
  const blocks = [...doc.querySelectorAll('main .block')];
  const status = blocks.reduce((acc, b) => {
    const s = b.dataset.blockStatus || 'undecorated';
    acc[s] = (acc[s] || 0) + 1;
    return acc;
  }, {});
  const imgs = [...doc.querySelectorAll('main img')];

  const facts = {
    userAgent: navigator.userAgent,
    viewport: `${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio}`,
    readyState: doc.readyState,
    msSinceNavigationStart: Math.round(t0),
    msAfterLoadEvent: nav?.loadEventEnd ? Math.round(t0 - nav.loadEventEnd) : 'load event not finished',
    host: window.location.host,
    delayedJsLoaded: resources.some((n) => n.includes('/scripts/delayed.js')),
    lazyJsLoaded: resources.some((n) => n.includes('/scripts/lazy.js')),
    bodyAppear: doc.body.classList.contains('appear'),
    headerDecorated: !!doc.querySelector('header .header, header .nav-wrapper, header > div'),
    blocks: status,
    images: `${imgs.filter((i) => i.complete).length}/${imgs.length} complete`,
    requestedDelayS: delay,
    msInProbe: Math.round(performance.now() - t0),
  };
  return {
    id: 'runtime-probe',
    title: 'Probe: crawler runtime (temporary)',
    alignment: 'NA',
    reasoning: Object.entries(facts).map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`).join('; '),
  };
}
