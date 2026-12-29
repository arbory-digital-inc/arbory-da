/*
 * Cookieless, privacy-first web analytics via Cloudflare Web Analytics.
 *
 * Stores no cookies or browser storage and collects no personal data, so it
 * runs unconditionally on production (like Adobe RUM) to provide an accurate
 * baseline across all regions regardless of cookie banner opt-in.
 *
 * To activate: in Cloudflare Dashboard -> Analytics & Logs -> Web Analytics,
 * add blog.arborydigital.com and paste the beacon token below.
 */
const PRODUCTION_HOSTNAMES = new Set(['blog.arborydigital.com']);
const CF_BEACON_TOKEN = '';
const BEACON_SRC = 'https://static.cloudflareinsights.com/beacon.min.js';

export default function initCloudflareAnalytics(
  token = CF_BEACON_TOKEN,
  hostname = window.location.hostname,
) {
  if (!token || !PRODUCTION_HOSTNAMES.has(hostname)) return false;
  if (document.querySelector(`script[src="${BEACON_SRC}"]`)) return false;

  const script = document.createElement('script');
  script.defer = true;
  script.src = BEACON_SRC;
  script.dataset.cfBeacon = JSON.stringify({ token });
  document.head.append(script);
  return true;
}
