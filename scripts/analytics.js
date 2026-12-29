/*
 * Measurement tools that set cookies or record sessions.
 * Managed by scripts/utils/consent.js under two separate categories:
 *   - "analytics": Google Analytics 4 (pageviews)
 *   - "replay": Microsoft Clarity + New Relic (heatmaps, session replay, RUM)
 */
import initClarity from './clarity.js';

const PRODUCTION_HOSTNAME = 'blog.arborydigital.com';
const GA_ID = 'G-9RTBV1LRPP';
const CLARITY_ID = 'wz72pervtb';
// New Relic is ~65 KB; keep it off the LCP path, as delayed.js used to.
const NEW_RELIC_DELAY = 3000;

function loadScript(src) {
  if (document.querySelector(`script[src="${src}"]`)) return;
  const script = document.createElement('script');
  script.src = src;
  script.async = true;
  document.head.append(script);
}

function loadGoogleAnalytics() {
  loadScript(`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`);
  window.dataLayer = window.dataLayer || [];
  function gtag() {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer.push(arguments);
  }
  window.gtag = gtag;
  // Consent Mode v2: analytics granted, no advertising on this site.
  gtag('consent', 'default', {
    analytics_storage: 'granted',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
  });
  gtag('js', new Date());
  gtag('config', GA_ID);
  window.dispatchEvent(new Event('gtaginit'));
}

let analyticsLoaded = false;
let replayLoaded = false;

export default function loadAnalytics() {
  if (analyticsLoaded) return;
  analyticsLoaded = true;

  if (window.location.hostname === PRODUCTION_HOSTNAME) {
    loadGoogleAnalytics();
  }
}

export function loadSessionReplay() {
  if (replayLoaded) return;
  replayLoaded = true;

  if (window.location.hostname === PRODUCTION_HOSTNAME) {
    initClarity(CLARITY_ID);
    window.clarity('consentv2', { ad_Storage: 'denied', analytics_Storage: 'granted' });
  }

  window.setTimeout(() => loadScript('/scripts/newrelic.js'), NEW_RELIC_DELAY);
}

/** Tell GA4 to stop writing cookies; the page reloads right after. */
export function revokeAnalytics() {
  window.gtag?.('consent', 'update', { analytics_storage: 'denied' });
}

/** Tell Clarity to stop writing cookies; the page reloads right after. */
export function revokeSessionReplay() {
  window.clarity?.('consentv2', { ad_Storage: 'denied', analytics_Storage: 'denied' });
}
