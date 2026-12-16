/*
 * Cookie consent (vanilla-cookieconsent v3, MIT, vendored in /deps/cookieconsent).
 *
 * Google Analytics, Microsoft Clarity and New Relic load only after the visitor
 * accepts the "analytics" category. The library stays off the critical path:
 *   - first visit, or expired/outdated consent: load the library, show the banner
 *   - returning visitor with a stored choice: read the cookie, no library download
 *   - "Cookie preferences" clicked: load the library on demand, open preferences
 */
import { loadCSS } from '../aem.js';
import { getLanguage } from '../lang.js';
import loadAnalytics, { revokeAnalytics } from '../analytics.js';
import { copyFor } from './consent-copy.js';

const COOKIE_NAME = 'arbory_cc';
// Bump to ask every visitor again, e.g. after adding a new tracking tool.
const REVISION = 1;
const ANALYTICS = 'analytics';
const PREFS_HASH = '#cookie-preferences';
const PREFS_TRIGGER = `[data-cookie-preferences], a[href$="${PREFS_HASH}"]`;
const NEW_RELIC_STORAGE = /^NRBA_/;

let consentLib;

function applyConsent(categories = []) {
  if (categories.includes(ANALYTICS)) loadAnalytics();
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

/**
 * The choice the library stored, read without loading the library.
 * @returns {{ categories: string[] } | null} null when there is no valid, current consent
 */
export function getStoredConsent() {
  const entry = document.cookie.split('; ').find((c) => c.startsWith(`${COOKIE_NAME}=`));
  if (!entry) return null;
  try {
    const value = JSON.parse(decodeURIComponent(entry.slice(COOKIE_NAME.length + 1)));
    if (!Array.isArray(value?.categories) || value.revision !== REVISION) return null;
    if (value.expirationTime && value.expirationTime < Date.now()) return null;
    return value;
  } catch {
    return null;
  }
}

/**
 * Analytics cookies to erase on reject. GA writes to the registrable domain
 * (.arborydigital.com), not the blog host, so both are listed.
 */
function analyticsCookies() {
  const names = [/^_ga/, '_gid', /^_gat/, '_clck', '_clsk'];
  const host = window.location.hostname;
  const domains = [host];
  if (host.endsWith('arborydigital.com')) domains.push('.arborydigital.com');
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
            body: [cookieRow(COOKIE_NAME, time.m6, 'blog.arborydigital.com')],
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

function config() {
  const { lang, copy } = copyFor(getLanguage());
  return {
    revision: REVISION,
    autoClearCookies: true,
    // Crawlers and Lighthouse never see the banner and never get tracking.
    hideFromBots: true,
    // A browser sending Global Privacy Control starts with analytics off.
    respectGpc: true,
    cookie: {
      name: COOKIE_NAME,
      // Ask again sooner when someone only accepted the essentials.
      expiresAfterDays: (acceptType) => (acceptType === 'all' ? 365 : 182),
      sameSite: 'Lax',
      secure: window.location.protocol === 'https:',
    },
    guiOptions: {
      consentModal: {
        layout: 'box wide',
        position: 'bottom left',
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
        autoClear: { cookies: analyticsCookies(), reloadPage: true },
      },
    },
    onConsent: ({ cookie }) => {
      applyConsent(cookie.categories);
      if (!cookie.categories.includes(ANALYTICS)) clearNewRelicStorage();
    },
    onChange: ({ cookie, changedCategories }) => {
      if (!changedCategories.includes(ANALYTICS)) return;
      if (cookie.categories.includes(ANALYTICS)) {
        loadAnalytics();
      } else {
        revokeAnalytics();
        clearNewRelicStorage();
      }
    },
    language: {
      default: lang,
      translations: { [lang]: translation(copy) },
    },
  };
}

function loadConsentLib() {
  if (!consentLib) {
    const base = window.hlx?.codeBasePath || '';
    consentLib = Promise.all([
      import('../../deps/cookieconsent/cookieconsent.esm.js'),
      loadCSS(`${base}/deps/cookieconsent/cookieconsent.css`),
      loadCSS(`${base}/styles/consent.css`),
    ]).then(async ([cc]) => {
      await cc.run(config());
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

export default function initConsent() {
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
    if (!stored.categories.includes(ANALYTICS)) clearNewRelicStorage();
    return;
  }
  loadConsentLib();
}
