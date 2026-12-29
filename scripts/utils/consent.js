/*
 * Cookie consent (vanilla-cookieconsent v3, MIT, vendored in /deps/cookieconsent).
 *
 * Consent mode is geo-aware via the CDN's /consent-region edge endpoint:
 *   - EU/EEA/UK/CH + Quebec (or GPC, bots, errors, preview): strict opt-in
 *   - Verified opt-out regions (e.g. US): GA4 loads by default with opt-out in
 *     the footer; session replay (Clarity + New Relic) stays opt-in everywhere.
 *
 * Consent is shared across *.arborydigital.com via the arbory_cc cookie.
 */
import { loadCSS } from '../aem.js';
import { getLanguage } from '../lang.js';
import loadAnalytics, {
  loadSessionReplay,
  revokeAnalytics,
  revokeSessionReplay,
} from '../analytics.js';
import { copyFor } from './consent-copy.js';

const COOKIE_NAME = 'arbory_cc';
// Bump to ask every visitor again (shared .arborydigital.com domain + split categories).
const REVISION = 2;
const ANALYTICS = 'analytics';
const REPLAY = 'replay';
const PREFS_HASH = '#cookie-preferences';
const PREFS_TRIGGER = `[data-cookie-preferences], a[href$="${PREFS_HASH}"]`;
const NEW_RELIC_STORAGE = /^NRBA_/;
const CONSENT_REGION_URL = '/consent-region';
const CONSENT_REGION_TIMEOUT_MS = 1500;
const BOT_UA = /bot|crawl|spider|slurp|teoma/i;

let consentLib;
let detectedModePromise;

function applyConsent(categories = []) {
  if (categories.includes(ANALYTICS)) loadAnalytics();
  if (categories.includes(REPLAY)) loadSessionReplay();
}

/** New Relic keeps its session in localStorage, which autoClear does not touch. */
function clearNewRelicStorage() {
  try {
    Object.keys(localStorage)
      .filter((key) => NEW_RELIC_STORAGE.test(key))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    // storage blocked: nothing to clear
  }
}

export function cookieDomain(hostname = window.location.hostname) {
  return hostname === 'arborydigital.com' || hostname.endsWith('.arborydigital.com')
    ? '.arborydigital.com'
    : undefined;
}

export function isBot(nav = window.navigator) {
  return Boolean(nav?.webdriver || (nav?.userAgent && BOT_UA.test(nav.userAgent)));
}

/**
 * Queries the Adobe Managed CDN /consent-region synthetic endpoint.
 * Always fails closed to 'opt-in' on GPC, bots, errors, timeouts, or 404.
 */
export async function detectConsentMode(
  fetchImpl = window.fetch?.bind(window),
  nav = window.navigator,
) {
  if (nav?.globalPrivacyControl === true || isBot(nav) || !fetchImpl) return 'opt-in';

  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller
    ? window.setTimeout(() => controller.abort(), CONSENT_REGION_TIMEOUT_MS)
    : null;
  try {
    const resp = await fetchImpl(CONSENT_REGION_URL, {
      method: 'GET',
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (resp?.ok && resp.headers?.get('x-consent-mode') === 'opt-out') {
      return 'opt-out';
    }
    return 'opt-in';
  } catch {
    return 'opt-in';
  } finally {
    if (timer) window.clearTimeout(timer);
  }
}

function getConsentMode() {
  if (!detectedModePromise) detectedModePromise = detectConsentMode();
  return detectedModePromise;
}

function clearStaleHostCookie() {
  if (!cookieDomain()) return;
  document.cookie = `${COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax`;
}

/**
 * The choice the library stored, read without loading the library.
 * Scans every arbory_cc entry so a stale host-only cookie cannot shadow a
 * valid shared .arborydigital.com cookie.
 * @returns {{ categories: string[] } | null} null when there is no valid, current consent
 */
export function getStoredConsent(cookieString = document.cookie) {
  if (!cookieString) return null;
  const prefix = `${COOKIE_NAME}=`;
  const entries = cookieString.split('; ').filter((c) => c.startsWith(prefix));
  let sawStale = false;
  for (let i = 0; i < entries.length; i += 1) {
    try {
      const value = JSON.parse(decodeURIComponent(entries[i].slice(prefix.length)));
      const validRev = Array.isArray(value?.categories) && value.revision === REVISION;
      const expired = value?.expirationTime && value.expirationTime < Date.now();
      if (validRev && !expired) {
        if (sawStale && cookieString === document.cookie) clearStaleHostCookie();
        return value;
      }
      sawStale = true;
    } catch {
      sawStale = true;
    }
  }
  return null;
}

/**
 * Cookies to erase on reject. GA and Clarity write to .arborydigital.com as
 * well as the current host, so both are listed.
 */
function scopedCookies(names) {
  const host = window.location.hostname;
  const shared = cookieDomain(host);
  const domains = shared ? [host, shared] : [host];
  return domains.flatMap((domain) => names.map((name) => ({ name, domain })));
}

function cookieRow(name, duration, service) {
  return { name, duration, service };
}

function translation(copy) {
  const { time, cols } = copy;
  const link = `<strong>${copy.footerLink}</strong>`;
  const headers = { name: cols.name, duration: cols.duration, service: cols.service };
  return {
    consentModal: {
      label: copy.label,
      title: copy.title,
      /*
       * The banner appears after the page's real content, so it must never be the
       * largest text block on screen or it becomes the LCP element on phones.
       * LCP measures each block-level text element separately, so the copy renders
       * as short display:block lines (.cc-line in styles/consent.css).
       */
      description: copy.lines
        .map((line) => `<span class="cc-line">${line.replace('{link}', link)}</span>`)
        .join(' '),
      acceptAllBtn: copy.accept,
      acceptNecessaryBtn: copy.reject,
      showPreferencesBtn: copy.preferences,
    },
    preferencesModal: {
      title: copy.preferencesTitle,
      acceptAllBtn: copy.accept,
      acceptNecessaryBtn: copy.reject,
      savePreferencesBtn: copy.save,
      closeIconLabel: copy.close,
      sections: [
        { description: copy.intro },
        {
          title: `${copy.necessaryTitle} <span class="pm__badge">${copy.alwaysOn}</span>`,
          description: copy.necessary,
          linkedCategory: 'necessary',
          cookieTable: {
            caption: copy.necessaryTitle,
            headers,
            body: [cookieRow(COOKIE_NAME, time.m6, '.arborydigital.com')],
          },
        },
        {
          title: copy.analyticsTitle,
          description: copy.analytics,
          linkedCategory: ANALYTICS,
          cookieTable: {
            caption: copy.analyticsTitle,
            headers,
            body: [
              cookieRow('_ga', time.y2, 'Google Analytics'),
              cookieRow('_ga_*', time.y2, 'Google Analytics'),
            ],
          },
        },
        {
          title: copy.replayTitle,
          description: copy.replay,
          linkedCategory: REPLAY,
          cookieTable: {
            caption: copy.replayTitle,
            headers,
            body: [
              cookieRow('_clck', time.y1, 'Microsoft Clarity'),
              cookieRow('_clsk', time.d1, 'Microsoft Clarity'),
              cookieRow('NRBA_SESSION', time.session, 'New Relic'),
            ],
          },
        },
      ],
    },
  };
}

function config(mode) {
  const { lang, copy } = copyFor(getLanguage());
  const domain = cookieDomain();
  const isOptOut = mode === 'opt-out';
  return {
    mode,
    autoShow: !isOptOut,
    revision: REVISION,
    autoClearCookies: true,
    // Crawlers and Lighthouse never see the banner and never get tracking.
    hideFromBots: true,
    // A browser sending Global Privacy Control starts with analytics off.
    respectGpc: true,
    cookie: {
      name: COOKIE_NAME,
      ...(domain ? { domain } : {}),
      path: '/',
      // Ask again sooner when someone only accepted the essentials.
      expiresAfterDays: (acceptType) => (acceptType === 'all' ? 365 : 182),
      sameSite: 'Lax',
      secure: window.location.protocol === 'https:',
    },
    guiOptions: {
      consentModal: {
        layout: 'bar',
        position: 'bottom',
        equalWeightButtons: true,
        flipButtons: false,
      },
      preferencesModal: {
        layout: 'box',
        equalWeightButtons: true,
        flipButtons: false,
      },
    },
    categories: {
      necessary: { enabled: true, readOnly: true },
      [ANALYTICS]: {
        enabled: isOptOut,
        autoClear: {
          cookies: scopedCookies([/^_ga/, '_gid', /^_gat/]),
          reloadPage: true,
        },
      },
      [REPLAY]: {
        enabled: false,
        autoClear: {
          cookies: scopedCookies(['_clck', '_clsk']),
          reloadPage: true,
        },
      },
    },
    onConsent: ({ cookie }) => {
      clearStaleHostCookie();
      applyConsent(cookie.categories);
      if (!cookie.categories.includes(ANALYTICS)) revokeAnalytics();
      if (!cookie.categories.includes(REPLAY)) {
        revokeSessionReplay();
        clearNewRelicStorage();
      }
    },
    onChange: ({ cookie, changedCategories }) => {
      if (changedCategories.includes(ANALYTICS)) {
        if (cookie.categories.includes(ANALYTICS)) loadAnalytics();
        else revokeAnalytics();
      }
      if (changedCategories.includes(REPLAY)) {
        if (cookie.categories.includes(REPLAY)) {
          loadSessionReplay();
        } else {
          revokeSessionReplay();
          clearNewRelicStorage();
        }
      }
    },
    language: {
      default: lang,
      translations: { [lang]: translation(copy) },
    },
  };
}

function loadConsentLib(modePromise = getConsentMode()) {
  if (!consentLib) {
    const base = window.hlx?.codeBasePath || '';
    consentLib = Promise.all([
      import('../../deps/cookieconsent/cookieconsent.esm.js'),
      loadCSS(`${base}/deps/cookieconsent/cookieconsent.css`),
      loadCSS(`${base}/styles/consent.css`),
      modePromise,
    ]).then(async ([cc, , , mode]) => {
      await cc.run(config(mode));
      return cc;
    }).catch((err) => {
      consentLib = null;
      throw err;
    });
  }
  return consentLib;
}

export async function showCookiePreferences() {
  const cc = await loadConsentLib();
  cc.showPreferences();
}

/** The footer label for the current language. */
export function footerLinkLabel() {
  return copyFor(getLanguage()).copy.footerLink;
}

export default async function initConsent() {
  document.addEventListener('click', (e) => {
    if (!e.target.closest(PREFS_TRIGGER)) return;
    e.preventDefault();
    showCookiePreferences();
  });

  // Deep link: any page with #cookie-preferences opens the preferences modal,
  // on load or when the hash changes on an open page.
  window.addEventListener('hashchange', () => {
    if (window.location.hash === PREFS_HASH) showCookiePreferences();
  });
  if (window.location.hash === PREFS_HASH) {
    showCookiePreferences();
    return;
  }

  const stored = getStoredConsent();
  if (stored) {
    applyConsent(stored.categories);
    // A running agent can rewrite its session just before the revoke reload.
    if (!stored.categories.includes(REPLAY)) clearNewRelicStorage();
    return;
  }

  const mode = await getConsentMode();
  if (mode === 'opt-out') {
    // Non-opt-in region without GPC: run GA4 by default; keep session replay
    // (Clarity + New Relic) opt-in and load preferences on demand from footer.
    loadAnalytics();
    clearNewRelicStorage();
    return;
  }

  loadConsentLib(Promise.resolve('opt-in'));
}
